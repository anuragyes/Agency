import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import Icon from "./Icon";
import { IconBtn, Pill, Spinner, cx } from "./kit";
import { API_BASE, askConnectHelp, getConnectedAccounts } from "../api";
import { useWorkspace } from "../store";

const OPEN_KEY = "sociva.connectChat.open";
const MSG_KEY = "sociva.connectChat.messages";

const DEFAULT_WELCOME = {
  id: "welcome",
  role: "bot",
  text: "Hi! I'm your Connect Assistant. I stay floating here while you move around Sociva so you never lose your next step. Which social account would you like to connect?",
  steps: [],
  quickReplies: [
    "How do I connect Instagram?",
    "How do I connect Facebook Page?",
    "How do I connect YouTube?",
    "I got an error connecting",
  ],
  action: null,
};

const loadStoredOpen = () => {
  try {
    return sessionStorage.getItem(OPEN_KEY) === "true";
  } catch {
    return false;
  }
};

const loadStoredMessages = () => {
  try {
    const raw = JSON.parse(sessionStorage.getItem(MSG_KEY) || "null");
    if (Array.isArray(raw) && raw.length > 0) return raw;
  } catch {
    // ignore invalid storage
  }
  return [DEFAULT_WELCOME];
};

export default function ConnectHelpChatbot() {
  const { current } = useWorkspace();
  const loc = useLocation();
  const navigate = useNavigate();

  const [open, setOpen] = useState(loadStoredOpen);
  const [messages, setMessages] = useState(loadStoredMessages);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [activePlatform, setActivePlatform] = useState(null);
  const [connectedPlatforms, setConnectedPlatforms] = useState([]);
  const [modalOpen, setModalOpen] = useState(false);

  const listEndRef = useRef(null);
  const lastAutoPlatformRef = useRef(null);
  const lastHandledSearchRef = useRef("");

  // Persist open state & messages across navigation and actions
  useEffect(() => {
    try {
      sessionStorage.setItem(OPEN_KEY, open ? "true" : "false");
    } catch { }
  }, [open]);

  useEffect(() => {
    try {
      sessionStorage.setItem(MSG_KEY, JSON.stringify(messages.slice(-30)));
    } catch { }
    listEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, open]);

  // Toggle body class so the "Connect an account" modal shifts beside the chatbot on desktop
  useEffect(() => {
    if (open && modalOpen) {
      document.body.classList.add("sa-connect-chat-open");
    } else {
      document.body.classList.remove("sa-connect-chat-open");
    }
    return () => document.body.classList.remove("sa-connect-chat-open");
  }, [open, modalOpen]);

  // Keep connected platforms status synced
  const refreshStatus = async () => {
    try {
      const res = await getConnectedAccounts(current?._id);
      const list = [...new Set((res?.data || []).filter((a) => a.status === "connected").map((a) => a.platform))];
      setConnectedPlatforms(list);
    } catch {
      // ignore network errors silently
    }
  };

  useEffect(() => {
    refreshStatus();
  }, [current?._id, loc.pathname]);

  const sendQuery = async (text, opts = {}) => {
    const cleanText = String(text || "").trim();
    const isInit = opts.isInit || cleanText === "__init__";
    if (!cleanText && !isInit) return;

    if (!isInit) {
      setMessages((prev) => [
        ...prev,
        { id: `u-${Date.now()}`, role: "user", text: cleanText },
      ]);
      setInput("");
    }

    setLoading(true);
    try {
      const historyPayload = messages.slice(-6).map((m) => ({ role: m.role, text: m.text }));
      const res = await askConnectHelp({
        message: cleanText || "__init__",
        history: historyPayload,
        platform: opts.platform ?? activePlatform,
        productId: current?._id || null,
        lastError: opts.lastError || "",
      });
      const d = res?.data;
      if (d?.connectedPlatforms) setConnectedPlatforms(d.connectedPlatforms);
      if (d?.reply) {
        setMessages((prev) => [
          ...prev,
          {
            id: `b-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            role: "bot",
            text: d.reply,
            steps: d.steps || [],
            quickReplies: d.quickReplies || [],
            action: d.action || null,
          },
        ]);
      }
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: "bot",
          text: err.message || "Couldn't reach Connect Assistant right now. Make sure the backend is running.",
          steps: [],
          quickReplies: ["How do I connect Instagram?", "How do I connect YouTube?"],
          action: null,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  // Listen for Connect Account modal opening/closing in SocialAccounts.jsx
  useEffect(() => {
    const onConnectModal = (e) => {
      const detail = e?.detail || {};
      const isOpen = Boolean(detail.open);
      setModalOpen(isOpen);

      if (!isOpen) {
        lastAutoPlatformRef.current = null;
        return;
      }

      const plat = detail.platform || null;
      setActivePlatform(plat);
      // Automatically open beside "Connect an account" when clicked
      setOpen(true);

      // Push platform-specific guidance once when opening a specific platform
      if (plat && lastAutoPlatformRef.current !== plat && !detail.isConnected) {
        lastAutoPlatformRef.current = plat;
        sendQuery("__init__", { isInit: true, platform: plat });
      }
    };

    window.addEventListener("sociva:connect-modal", onConnectModal);
    return () => window.removeEventListener("sociva:connect-modal", onConnectModal);
  });

  // Auto-diagnose OAuth callback query params (?error=... or ?connected=...) or custom event
  useEffect(() => {
    const handleOAuthOutcome = (err, connected) => {
      if (err) {
        setOpen(true);
        sendQuery("__init__", { isInit: true, lastError: err });
      } else if (connected) {
        refreshStatus();
        if (open) {
          setMessages((prev) => [
            ...prev,
            {
              id: `ok-${Date.now()}`,
              role: "bot",
              text: `Awesome! Your ${connected === "youtube" ? "YouTube" : "Meta (Instagram / Facebook)"} account is now connected and ready.`,
              steps: ["You can now generate posts, research live hashtags, and publish or schedule directly."],
              quickReplies: ["How do I connect another account?"],
              action: { type: "navigate", label: "Go to AI Content Studio", to: "/app/studio" },
            },
          ]);
        }
      }
    };

    const onOAuthEvent = (e) => {
      const { error, connected } = e?.detail || {};
      handleOAuthOutcome(error, connected);
    };
    window.addEventListener("sociva:oauth-result", onOAuthEvent);

    if (loc.search && loc.search !== lastHandledSearchRef.current) {
      const params = new URLSearchParams(loc.search);
      const err = params.get("error");
      const connected = params.get("connected");
      if (err || connected) {
        lastHandledSearchRef.current = loc.search;
        handleOAuthOutcome(err, connected);
      }
    }

    return () => window.removeEventListener("sociva:oauth-result", onOAuthEvent);
  }, [loc.search, open]);

  const handleActionClick = (action) => {
    if (!action) return;
    const token = encodeURIComponent(localStorage.getItem("sociva_token") || "");
    const pid = current?._id || "";

    if (action.type === "meta_oauth") {
      window.location.href = `${API_BASE}/api/auth/meta/connect?productId=${pid}&token=${token}`;
    } else if (action.type === "youtube_oauth") {
      window.location.href = `${API_BASE}/api/auth/youtube/connect?productId=${pid}&token=${token}`;
    } else if (action.type === "external_link" && action.url) {
      window.open(action.url, "_blank", "noopener,noreferrer");
    } else if (action.type === "navigate" && action.to) {
      navigate(action.to);
    }
  };

  const handleReset = () => {
    setMessages([DEFAULT_WELCOME]);
    lastAutoPlatformRef.current = null;
  };

  const handleClose = () => {
    setOpen(false);
  };

  const isAccountsPage = loc.pathname.startsWith("/app/accounts");

  return (
    <>
      {/* Floating Launcher Pill when Chatbot is shut down */}
      {!open && (
        <button
          type="button"
          className="sa-chatbot-launcher"
          onClick={() => setOpen(true)}
          title="Open Connect Help Assistant"
        >
          <span className="sa-chatbot-dot" />
          <Icon name="bot" size={18} />
          <span>{isAccountsPage ? "Need help connecting?" : "Connect Help"}</span>
        </button>
      )}

      {/* Persistent Floating Chatbot Window (stays open across pages & modal until × is clicked) */}
      {open && (
        <aside
          className="sa-chatbot"
          role="complementary"
          aria-label="Social Connect Help Chatbot"
          onMouseDown={(e) => e.stopPropagation()}
        >
          {/* Header with Reset & Cross (×) Shut Down Icon */}
          <div className="sa-chatbot-head">
            <div className="row" style={{ gap: 10 }}>
              <span className="sa-chatbot-avatar">
                <Icon name="bot" size={18} />
              </span>
              <div>
                <b style={{ fontSize: 14, display: "block", lineHeight: 1.2 }}>Connect Assistant</b>
                <span style={{ fontSize: 11.5, opacity: 0.85 }}>Step-by-step OAuth guide</span>
              </div>
            </div>
            <div className="row" style={{ gap: 4 }}>
              <IconBtn
                icon="refresh"
                label="Reset chat"
                onClick={handleReset}
                style={{ width: 30, height: 30, color: "#000", borderColor: "rgba(255,255,255,0.22)", background: "rgba(255,255,255,0.12)" }}
              />
              <IconBtn
                icon="x"
                label="Shut down chatbot"
                onClick={handleClose}
                style={{ width: 30, height: 30, color: "#000", borderColor: "rgba(255,255,255,0.22)", background: "rgba(255,255,255,0.16)" }}
              />
            </div>
          </div>

          {/* Live Connection Status Bar */}
          <div className="sa-chatbot-status">
            {["instagram", "facebook", "youtube"].map((p) => {
              const isConn = connectedPlatforms.includes(p);
              return (
                <Pill key={p} tone={isConn ? "green" : "gray"} icon={isConn ? "checkCircle" : "clock"}>
                  {p === "instagram" ? "IG" : p === "facebook" ? "FB" : "YT"}: {isConn ? "Connected" : "Not linked"}
                </Pill>
              );
            })}
          </div>

          {/* Message Feed */}
          <div className="sa-chatbot-body">
            {messages.map((m) => (
              <div key={m.id} className={cx("sa-chat-msg", m.role === "user" ? "is-user" : "is-bot")}>
                <div className="sa-chat-bubble">
                  <p style={{ margin: 0, whiteSpace: "pre-line" }}>{m.text}</p>

                  {Array.isArray(m.steps) && m.steps.length > 0 && (
                    <ol className="sa-chat-steps">
                      {m.steps.map((st, idx) => (
                        <li key={idx}>{st}</li>
                      ))}
                    </ol>
                  )}

                  {m.action && (
                    <button
                      type="button"
                      className="sa-chat-action"
                      onClick={() => handleActionClick(m.action)}
                    >
                      <Icon name={m.action.type === "external_link" ? "arrowUpRight" : "link"} size={14} />
                      <span>{m.action.label}</span>
                    </button>
                  )}
                </div>

                {m.role === "bot" && Array.isArray(m.quickReplies) && m.quickReplies.length > 0 && (
                  <div className="sa-chat-quicks">
                    {m.quickReplies.map((qr) => (
                      <button
                        key={qr}
                        type="button"
                        className="sa-chat-quick"
                        disabled={loading}
                        onClick={() => sendQuery(qr)}
                      >
                        {qr}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}

            {loading && (
              <div className="sa-chat-msg is-bot">
                <div className="sa-chat-bubble row" style={{ gap: 8 }}>
                  <Spinner size={14} />
                  <span className="small muted">Thinking…</span>
                </div>
              </div>
            )}
            <div ref={listEndRef} />
          </div>

          {/* Input Bar */}
          <form
            className="sa-chatbot-foot"
            onSubmit={(e) => {
              e.preventDefault();
              sendQuery(input);
            }}
          >
            <input
              className="sa-input"
              style={{ height: 38, fontSize: 13, flex: 1 }}
              placeholder="Ask anything about connecting…"
              value={input}
              disabled={loading}
              onChange={(e) => setInput(e.target.value)}
            />
            <button
              type="submit"
              className="sa-btn sa-btn-primary sa-btn-sm"
              disabled={loading || !input.trim()}
              style={{ height: 38, padding: "0 12px" }}
              aria-label="Send message"
            >
              <Icon name="send" size={15} />
            </button>
          </form>
        </aside>
      )}
    </>
  );
}
