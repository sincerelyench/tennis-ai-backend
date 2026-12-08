/**
 * Shared board between players and network coaches.
 * Local mirror (tennis-network-coach-messages-v1) for snappy UI + offline;
 * append also POSTs /api/coach/messages so server persists + WeChat subscribe (ZQ-150).
 * ZQ-182: optional video attach (videoUrl / videoName) alongside text.
 */

export type BoardFrom = "student" | "coach";

export type NetworkBoardMessage = {
  id: string;
  text: string;
  at: string;
  from: BoardFrom;
  status?: "pending" | "replied";
  kind?: "video-guidance" | "note" | "guidance";
  jobId?: string;
  /** Soft identity for coach → student targeting (display name or phone). */
  studentKey?: string;
  studentLabel?: string;
  /** Optional uploaded clip URL (player ask or coach offline reply). */
  videoUrl?: string;
  videoName?: string;
};

const MSG_KEY = "tennis-network-coach-messages-v1";

function emptyAll(): Record<string, NetworkBoardMessage[]> {
  return {};
}

function readAll(): Record<string, NetworkBoardMessage[]> {
  if (typeof window === "undefined") return emptyAll();
  try {
    const raw = window.localStorage.getItem(MSG_KEY);
    if (!raw) return emptyAll();
    const parsed = JSON.parse(raw) as Record<string, NetworkBoardMessage[]>;
    if (!parsed || typeof parsed !== "object") return emptyAll();
    return parsed;
  } catch {
    return emptyAll();
  }
}

function writeAll(all: Record<string, NetworkBoardMessage[]>) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(MSG_KEY, JSON.stringify(all));
  } catch {
    /* ignore */
  }
}

function normalize(item: Partial<NetworkBoardMessage> & { text?: string }): NetworkBoardMessage {
  const videoUrl = String(item.videoUrl || "").trim() || undefined;
  const videoName = String(item.videoName || "").trim() || undefined;
  let text = String(item.text || "").trim();
  if (!text && videoUrl) text = "[视频留言]";
  return {
    id: item.id || `m-${Date.now()}`,
    text,
    at: item.at || new Date().toISOString(),
    from: item.from === "coach" ? "coach" : "student",
    status: item.status || (item.from === "coach" ? "replied" : "pending"),
    kind: item.kind,
    jobId: item.jobId,
    studentKey: item.studentKey,
    studentLabel: item.studentLabel,
    videoUrl,
    videoName,
  };
}

export function readNetworkBoard(coachId: string): NetworkBoardMessage[] {
  if (!coachId) return [];
  const all = readAll();
  const list = Array.isArray(all[coachId]) ? all[coachId] : [];
  return list.map((row) =>
    normalize({
      ...row,
      from: row.from === "coach" ? "coach" : "student",
      text: row.text || "",
    }),
  );
}

export function writeNetworkBoard(coachId: string, list: NetworkBoardMessage[]) {
  if (!coachId) return;
  const all = readAll();
  all[coachId] = list.slice(-60).map((row) => normalize(row));
  writeAll(all);
}

function persistToServer(coachId: string, item: NetworkBoardMessage): void {
  if (typeof window === "undefined") return;
  void fetch("/tennis/api/coach/messages", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      coachId,
      text: item.text,
      from: item.from,
      kind: item.kind,
      jobId: item.jobId,
      studentKey: item.studentKey,
      studentLabel: item.studentLabel,
      videoUrl: item.videoUrl,
      videoName: item.videoName,
    }),
  }).catch(() => {
    /* offline — local mirror already saved */
  });
}

/**
 * Pull server board into localStorage mirror. Returns merged list.
 */
export async function hydrateNetworkBoardFromServer(
  coachId: string,
): Promise<NetworkBoardMessage[]> {
  if (!coachId || typeof window === "undefined") return readNetworkBoard(coachId);
  try {
    const res = await fetch(
      `/tennis/api/coach/messages?coachId=${encodeURIComponent(coachId)}`,
      { credentials: "include" },
    );
    if (!res.ok) return readNetworkBoard(coachId);
    const data = (await res.json()) as { messages?: NetworkBoardMessage[] };
    const remote = Array.isArray(data.messages) ? data.messages : [];
    if (remote.length === 0) return readNetworkBoard(coachId);
    const normalized = remote.map((row) =>
      normalize({
        ...row,
        text: row.text || "",
        from: row.from === "coach" ? "coach" : "student",
      }),
    );
    writeNetworkBoard(coachId, normalized);
    return normalized;
  } catch {
    return readNetworkBoard(coachId);
  }
}

export function appendNetworkBoard(
  coachId: string,
  item: Omit<NetworkBoardMessage, "id" | "at"> & { id?: string; at?: string },
): NetworkBoardMessage | null {
  const videoUrl = String(item.videoUrl || "").trim();
  const text = String(item.text || "").trim();
  if (!coachId || (!text && !videoUrl)) return null;
  const next = normalize({ ...item, text, videoUrl });
  const list = [...readNetworkBoard(coachId), next];
  writeNetworkBoard(coachId, list);
  // ZQ-150: server persist + subscribe push (event 5 includes coach messages)
  persistToServer(coachId, next);
  return next;
}

export function listBoardCoachIds(): string[] {
  return Object.keys(readAll()).filter(
    (id) => Array.isArray(readAll()[id]) && readAll()[id].length > 0,
  );
}

export function listStudentKeysForCoach(
  coachId: string,
): { key: string; label: string; count: number }[] {
  const map = new Map<string, { key: string; label: string; count: number }>();
  for (const row of readNetworkBoard(coachId)) {
    const key = row.studentKey || (row.from === "student" ? "default" : "");
    if (!key && row.from === "coach") continue;
    const useKey = key || "default";
    const label = row.studentLabel || (useKey === "default" ? "学员" : useKey);
    const prev = map.get(useKey) || { key: useKey, label, count: 0 };
    prev.count += 1;
    if (row.studentLabel) prev.label = row.studentLabel;
    map.set(useKey, prev);
  }
  if (map.size === 0) {
    return [{ key: "default", label: "学员", count: 0 }];
  }
  return [...map.values()];
}
