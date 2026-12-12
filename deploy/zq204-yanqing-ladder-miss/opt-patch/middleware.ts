import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { COACH_HIDDEN_REDIRECT, SHOW_COACH_TAB } from "@/lib/feature-flags";

const sessionCookie = "tennis_session";
const publicPaths = [
  "/login",
  // ZQ-203/ZQ-204: public ladder — guests may open 排行榜 (page + API)
  "/ladder",
  "/tennis/ladder",
  "/api/friends/ladder",
  "/tennis/api/friends/ladder",
  "/match-highlights",
  "/mp-entry",
  "/share",
  // 法律页公开（无需会话）
  "/privacy",
  "/terms",
  "/api/auth/code",
  "/api/auth/login",
  "/api/auth/register",
  "/api/auth/wechat",
  "/api/auth/mp-enter",
  "/api/auth/wechat-app",
  "/api/auth/logout",
  "/api/auth/session",
  "/api/geo/city",
  "/examples",
  "/icon.png",
  "/apple-icon.png",
  "/favicon.ico",
  "/demo-video-clean-preview.html", "/remove-analyze-preview.html", "/match-record-analyze.html",
  "/report-four-dim-preview.html",
  "/coach-eight-techniques.html",
  "/coach-video-guidance.html",
];

function withCors(request: NextRequest, response: NextResponse) {
  const origin = request.headers.get("origin");
  if (origin) {
    response.headers.set("Access-Control-Allow-Origin", origin);
    response.headers.set("Vary", "Origin");
    response.headers.set("Access-Control-Allow-Credentials", "true");
    response.headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization, Range");
    response.headers.set("Access-Control-Allow-Methods", "GET, HEAD, PUT, POST, OPTIONS");
    response.headers.set("Access-Control-Expose-Headers", "Content-Length, Content-Range, Accept-Ranges");
  }
  return response;
}

/** 访客只读榜：只放行 GET / HEAD；其它方法继续走鉴权。 */
function isGuestLeaderboard(pathname: string): boolean {
  return (
    pathname === "/guest/leaderboard" ||
    pathname === "/tennis/guest/leaderboard" ||
    pathname === "/api/guest/leaderboard" ||
    pathname === "/tennis/api/guest/leaderboard"
  );
}

/** 访客只读瞬间信息流：只放行 GET / HEAD（ZQ-203 moments-tab: isGuestMoments）。 */
function isGuestMoments(pathname: string): boolean {
  return (
    pathname === "/moments" ||
    pathname === "/tennis/moments" ||
    pathname === "/api/guest/moments" ||
    pathname === "/tennis/api/guest/moments"
  );
}


/**
 * 访客 AI / 视频分析：这里只放行到路由，具体授权在路由里完成
 * （登录会话或 zq_guest cookie + 内存任务归属）；访客内容不落库。
 */
function isGuestAi(pathname: string, method: string): boolean {
  const p = pathname.replace(/^\/tennis/, "");
  if (p === "/guest/coach" && (method === "GET" || method === "HEAD")) return true;
  if (p === "/api/guest/session" && (method === "GET" || method === "HEAD")) return true;
  if (p === "/api/guest/coach/chat" && method === "POST") return true;
  if (p === "/api/swing/analyze" && method === "POST") return true;
  // 任务状态 / 报告 / AI 点评：路由内会校验是本人会话任务还是本人访客任务。
  if (/^\/api\/swing\/jobs\/[^/]+(\/report|\/ai)?$/.test(p)) return true;
  return false;
}

export function middleware(request: NextRequest) {
  const p = request.nextUrl.pathname;
  if (p.includes("network-coach-chat")) return NextResponse.next();
  if (p.includes("coach-eight-techniques")) return NextResponse.next();
  if (p.includes("friends-matchmaking")) return NextResponse.next();
  if (p.includes("zq-friends-matchmaking-inject")) return NextResponse.next();

  const { pathname } = request.nextUrl;
  // ZQ-202: hide-coach redirect before auth wall (layout never runs for guests).
  if (
    !SHOW_COACH_TAB &&
    (
      pathname === "/coach" ||
      pathname.startsWith("/coach/") ||
      pathname === "/tennis/coach" ||
      pathname.startsWith("/tennis/coach/")
    )
  ) {
    const url = request.nextUrl.clone();
    const dest = COACH_HIDDEN_REDIRECT.startsWith("/")
      ? COACH_HIDDEN_REDIRECT
      : `/${COACH_HIDDEN_REDIRECT}`;
    url.pathname = pathname.startsWith("/tennis/") ? `/tennis${dest}` : dest;
    url.search = "";
    return NextResponse.redirect(url);
  }
  // WebView shells call the API cross-origin from appassets / app://. OPTIONS
  // preflight has no Bearer token. If we auth here, the browser drops the real
  // analysis and coach requests.
  if (pathname.startsWith("/api/") && request.method === "OPTIONS") {
    return withCors(request, new NextResponse(null, { status: 204 }));
  }
  if (/^(\/tennis)?\/api\/clips\/[^/]+$/.test(pathname) && (request.method === "GET" || request.method === "HEAD")) {
    return withCors(request, NextResponse.next());
  }
  if (
    /^(\/tennis)?\/api\/jobs\/[^/]+\/(overlay\.mp4|source\.mp4|preview\.jpg|cover\.jpg)$/.test(pathname) &&
    (request.method === "GET" || request.method === "HEAD")
  ) {
    return withCors(request, NextResponse.next());
  }
  if (/^(\/tennis)?\/api\/journey\/share\/[^/]+$/.test(pathname) && request.method === "GET") {
    return withCors(request, NextResponse.next());
  }
  // 访客排行榜：公开但只读。只对这两个精确路径放行 GET / HEAD，
  // 不能放进 publicPaths（那里会连同 POST / PUT 一起放行）。
  if (isGuestLeaderboard(pathname) && (request.method === "GET" || request.method === "HEAD")) {
    return withCors(request, NextResponse.next());
  }

  // ZQ-203 moments-tab: moments gate — guests may open 瞬间 (GET/HEAD only for API)
  if (isGuestMoments(pathname) && (request.method === "GET" || request.method === "HEAD")) {
    return withCors(request, NextResponse.next());
  }

  if (isGuestAi(pathname, request.method)) {
    return withCors(request, NextResponse.next());
  }


  // ZQ-189: public QIDO health probe for 动作指导 UI (analyze still requires login).
  if (
    (request.method === "GET" || request.method === "HEAD") &&
    (
      pathname === "/api/swing/health" ||
      pathname === "/tennis/api/swing/health"
    )
  ) {
    return withCors(request, NextResponse.next());
  }

  // ZQ-182 guest coach read: published list + selected coach (GET/HEAD only).
  // PUT /api/player/coach still requires session via the /api/ gate below.
  if (
    (request.method === "GET" || request.method === "HEAD") &&
    (
      pathname === "/api/coaches" ||
      pathname === "/tennis/api/coaches" ||
      pathname === "/api/player/coach" ||
      pathname === "/tennis/api/player/coach"
    )
  ) {
    return withCors(request, NextResponse.next());
  }

  if (publicPaths.some((path) => pathname === path || pathname.startsWith(`${path}/`))) {
    return withCors(request, NextResponse.next());
  }
  const cookie = request.cookies.get(sessionCookie)?.value;
  const bearer = request.headers.get("authorization") || "";
  const hasBearer = /^Bearer\s+[a-f0-9]{64}$/i.test(bearer);
  if (pathname.startsWith("/api/")) {
    if (cookie || hasBearer) return withCors(request, NextResponse.next());
    return withCors(request, NextResponse.json({ error: "Please sign in" }, { status: 401 }));
  }
  if (!cookie) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("next", pathname);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.png|apple-icon.png|star-demos\\.json|analyze-progress-preview\\.html|demo-video-clean-preview\\.html|report-four-dim-preview\\.html).*)"],
};
