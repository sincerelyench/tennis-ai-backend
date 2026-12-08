/**
 * Optional bridge to 涨球乐 /api/coach/messages.
 * Without COACH_UPSTREAM_BASE + token, Coach uses local JSON only.
 */
import {
  listLocalMessages,
  postLocalMessage,
  type BoardMessage,
} from "./store";

function upstreamBase() {
  return String(process.env.COACH_UPSTREAM_BASE || "").trim().replace(/\/$/, "");
}

function upstreamToken() {
  return String(process.env.COACH_UPSTREAM_TOKEN || "").trim();
}

function mapUpstream(row: Record<string, unknown>, coachId: string): BoardMessage {
  return {
    id: String(row.id || ""),
    coachId,
    text: String(row.text || ""),
    at: String(row.at || new Date().toISOString()),
    from: row.from === "coach" ? "coach" : "student",
    fromName: row.fromName ? String(row.fromName) : undefined,
    studentKey: row.studentKey ? String(row.studentKey) : undefined,
    studentLabel: row.studentLabel ? String(row.studentLabel) : undefined,
    kind: row.kind as BoardMessage["kind"],
    status: row.status as BoardMessage["status"],
    videoUrl: row.videoUrl ? String(row.videoUrl) : undefined,
    videoName: row.videoName ? String(row.videoName) : undefined,
  };
}

export async function fetchInbox(coachId: string): Promise<{
  source: "upstream" | "local";
  messages: BoardMessage[];
  warning?: string;
}> {
  const base = upstreamBase();
  const token = upstreamToken();
  if (!base || !token) {
    return { source: "local", messages: listLocalMessages(coachId) };
  }
  try {
    const res = await fetch(
      `${base}/api/coach/messages?coachId=${encodeURIComponent(coachId)}`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/json",
        },
        cache: "no-store",
      },
    );
    if (!res.ok) {
      return {
        source: "local",
        messages: listLocalMessages(coachId),
        warning: `upstream ${res.status}; fell back to local`,
      };
    }
    const data = (await res.json()) as { messages?: Record<string, unknown>[] };
    const messages = Array.isArray(data.messages)
      ? data.messages.map((m) => mapUpstream(m, coachId))
      : [];
    return { source: "upstream", messages };
  } catch (err) {
    return {
      source: "local",
      messages: listLocalMessages(coachId),
      warning: `upstream error; local fallback`,
    };
  }
}

export async function sendReply(input: {
  coachId: string;
  text: string;
  studentKey?: string;
  studentLabel?: string;
  videoUrl?: string;
  videoName?: string;
  fromName?: string;
}): Promise<{ ok: true; message: BoardMessage; source: "upstream" | "local" } | { ok: false; error: string }> {
  const base = upstreamBase();
  const token = upstreamToken();
  if (base && token) {
    try {
      const res = await fetch(`${base}/api/coach/messages`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          coachId: input.coachId,
          text: input.text,
          from: "coach",
          kind: "guidance",
          studentKey: input.studentKey,
          studentLabel: input.studentLabel,
          videoUrl: input.videoUrl,
          videoName: input.videoName,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { message?: Record<string, unknown> };
        if (data.message) {
          return {
            ok: true,
            source: "upstream",
            message: mapUpstream(data.message, input.coachId),
          };
        }
      }
    } catch {
      /* fall through to local */
    }
  }

  if (!input.text.trim() && !input.videoUrl) {
    return { ok: false, error: "内容为空" };
  }
  const message = postLocalMessage({
    coachId: input.coachId,
    text: input.text,
    from: "coach",
    fromName: input.fromName,
    studentKey: input.studentKey,
    studentLabel: input.studentLabel,
    kind: "guidance",
    status: "replied",
    videoUrl: input.videoUrl,
    videoName: input.videoName,
  });
  return { ok: true, source: "local", message };
}
