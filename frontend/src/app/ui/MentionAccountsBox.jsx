import { useState } from "react";
import Icon from "./Icon";
import { Btn, Pill, Spinner, cx, fmt, useToast } from "./kit";
import { suggestMentions } from "../api";

export const MAX_MENTIONS = 20;

const normalizeMention = (raw, platform = "instagram") => {
  const s = String(raw || "").trim().replace(/^@+/, "");
  if (!s) return "";
  if (platform === "facebook") {
    const cleaned = s.replace(/\s+/g, " ").replace(/[^\p{L}\p{N}._\- ]/gu, "").trim().slice(0, 60);
    return cleaned ? `@${cleaned}` : "";
  }
  const handle = s.replace(/\s+/g, "").replace(/[^a-zA-Z0-9._-]/g, "").slice(0, 40);
  return handle ? `@${handle}` : "";
};

export default function MentionAccountsBox({
  platform = "instagram",
  productId,
  productProfile,
  content = {},
  brief = null,
  userPrompt = "",
  onChangeMentions,
  disabled = false,
}) {
  const toast = useToast();
  const [suggestions, setSuggestions] = useState([]);
  const [loadingAi, setLoadingAi] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [aiError, setAiError] = useState("");
  const [manualInput, setManualInput] = useState("");

  const mentions = Array.isArray(content?.mentions) ? content.mentions : [];
  const chosenSet = new Set(mentions.map((m) => String(m).toLowerCase()));
  const atLimit = mentions.length >= MAX_MENTIONS;

  const platformLabel =
    platform === "facebook"
      ? "Facebook Pages"
      : platform === "youtube"
        ? "YouTube Channels"
        : "Instagram Accounts";

  const addHandles = (rawList) => {
    if (disabled) return;
    const next = [...mentions];
    const seen = new Set(next.map((m) => m.toLowerCase()));
    let hitLimit = false;

    for (const raw of rawList) {
      const m = normalizeMention(raw, platform);
      if (!m) continue;
      const key = m.toLowerCase();
      if (seen.has(key)) continue;
      if (next.length >= MAX_MENTIONS) {
        hitLimit = true;
        break;
      }
      seen.add(key);
      next.push(m);
    }

    if (hitLimit) {
      toast(`Maximum ${MAX_MENTIONS} accounts/pages can be mentioned per post.`, "error");
    }
    onChangeMentions(next);
  };

  const toggleMention = (raw) => {
    if (disabled) return;
    const m = normalizeMention(raw, platform);
    if (!m) return;
    const key = m.toLowerCase();
    if (chosenSet.has(key)) {
      onChangeMentions(mentions.filter((x) => x.toLowerCase() !== key));
      return;
    }
    if (atLimit) {
      toast(`Maximum ${MAX_MENTIONS} accounts/pages reached. Remove one to add another.`, "error");
      return;
    }
    onChangeMentions([...mentions, m]);
  };

  const handleManualAdd = (e) => {
    e?.preventDefault?.();
    if (disabled || !manualInput.trim()) return;
    const parts = manualInput.split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean);
    addHandles(parts);
    setManualInput("");
  };

  const handleAiSuggest = async () => {
    setLoadingAi(true);
    setAiError("");
    try {
      const res = await suggestMentions({
        platform,
        productId,
        productProfile,
        caption: content?.caption || content?.description || "",
        hook: content?.hook || "",
        brief,
        userPrompt,
        exclude: mentions,
      });
      const list = res?.data?.suggestions || [];
      setSuggestions(list);
      setHasLoaded(true);
      if (!list.length) {
        setAiError("No suggestions found for this topic — add usernames manually below.");
      }
    } catch (err) {
      setAiError(err.message || "Failed to fetch AI mention suggestions.");
    } finally {
      setLoadingAi(false);
    }
  };

  return (
    <div
      style={{
        display: "grid",
        gap: 12,
        padding: 16,
        background: "var(--sa-bg)",
        borderRadius: 16,
        border: "1px solid var(--sa-border)",
      }}
    >
      {/* Header */}
      <div className="row between wrap" style={{ gap: 8 }}>
        <div>
          <label className="strong" style={{ fontSize: 14, display: "flex", alignItems: "center", gap: 6 }}>
            <Icon name="at" size={15} style={{ color: "var(--sa-primary)" }} />
            Mention Accounts / Pages ({mentions.length} / {MAX_MENTIONS})
          </label>
          <span className="small muted">
            Tag relevant {platformLabel} before approving & publishing (max {MAX_MENTIONS})
          </span>
        </div>

        {!disabled && (
          <Btn
            size="sm"
            variant="soft"
            icon="sparkles"
            loading={loadingAi}
            onClick={handleAiSuggest}
          >
            {hasLoaded ? "Refresh AI Suggestions" : `AI Suggest ~5 ${platform === "facebook" ? "Pages" : "Accounts"}`}
          </Btn>
        )}
      </div>

      {/* Selected Mentions Chips */}
      {mentions.length > 0 && (
        <div className="sa-tagrow wrap" style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {mentions.map((m) => (
            <button
              key={m}
              type="button"
              disabled={disabled}
              className="sa-igtag on"
              style={{
                cursor: disabled ? "default" : "pointer",
                background: "rgba(91, 76, 246, 0.1)",
                borderColor: "rgba(91, 76, 246, 0.35)",
                color: "var(--sa-primary)",
              }}
              onClick={() => toggleMention(m)}
              title={disabled ? m : "Click to remove mention"}
            >
              {m} {!disabled && "×"}
            </button>
          ))}
        </div>
      )}

      {/* Option 1: AI-Discovered Accounts / Pages (~5) */}
      {loadingAi && (
        <div className="row small muted" style={{ gap: 8, padding: "6px 0" }}>
          <Spinner size={15} />
          Finding & verifying relevant {platformLabel} for your post…
        </div>
      )}

      {aiError && <p className="small red" style={{ margin: 0 }}>{aiError}</p>}

      {!loadingAi && suggestions.length > 0 && (
        <div style={{ display: "grid", gap: 8 }}>
          <span className="small muted">
            AI found {suggestions.length} relevant {platformLabel} — click to mention:
          </span>
          <div style={{ display: "grid", gap: 8 }}>
            {suggestions.map((acc) => {
              const handle = normalizeMention(acc.mention || acc.username, platform);
              const isSelected = chosenSet.has(handle.toLowerCase());
              return (
                <div
                  key={acc.username || handle}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 10,
                    padding: "8px 12px",
                    background: isSelected ? "rgba(91, 76, 246, 0.06)" : "#fff",
                    border: isSelected ? "1.5px solid var(--sa-primary)" : "1px solid var(--sa-border)",
                    borderRadius: 12,
                  }}
                >
                  <div className="row" style={{ gap: 10, minWidth: 0, flex: 1 }}>
                    {acc.profilePictureUrl ? (
                      <img
                        src={acc.profilePictureUrl}
                        alt=""
                        referrerPolicy="no-referrer"
                        style={{ width: 34, height: 34, borderRadius: "50%", objectFit: "cover", flexShrink: 0 }}
                      />
                    ) : (
                      <span
                        style={{
                          width: 34,
                          height: 34,
                          borderRadius: "50%",
                          background: "rgba(91, 76, 246, 0.1)",
                          color: "var(--sa-primary)",
                          display: "grid",
                          placeItems: "center",
                          fontWeight: 700,
                          fontSize: 13,
                          flexShrink: 0,
                        }}
                      >
                        @
                      </span>
                    )}
                    <div style={{ minWidth: 0 }}>
                      <div className="row wrap" style={{ gap: 6, alignItems: "center" }}>
                        <b style={{ fontSize: 13 }}>{acc.name || acc.username}</b>
                        <span className="small muted">{handle}</span>
                        {acc.verified ? (
                          <Pill tone="green">Verified{acc.followers != null ? ` · ${fmt(acc.followers)}` : ""}</Pill>
                        ) : (
                          <Pill tone="blue">AI Pick</Pill>
                        )}
                      </div>
                      {acc.reason && (
                        <div className="small muted" style={{ fontSize: 11.5, marginTop: 2 }}>
                          {acc.reason}
                        </div>
                      )}
                    </div>
                  </div>

                  <Btn
                    size="sm"
                    variant={isSelected ? "primary" : "outline"}
                    disabled={disabled || (!isSelected && atLimit)}
                    onClick={() => toggleMention(handle)}
                  >
                    {isSelected ? "✓ Mentioned" : "+ Mention"}
                  </Btn>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Option 2: Manual Entry at the Bottom */}
      {!disabled && (
        <form onSubmit={handleManualAdd} className="row wrap" style={{ gap: 8, marginTop: 2 }}>
          <input
            className="sa-input"
            style={{ height: 36, fontSize: 13, flex: "1 1 220px", background: "#fff" }}
            placeholder={
              atLimit
                ? `Maximum ${MAX_MENTIONS} mentions reached`
                : `Manually enter ${platform === "facebook" ? "Page name or @handle" : "@username"} (comma-separated for multiple)...`
            }
            value={manualInput}
            disabled={atLimit}
            onChange={(e) => setManualInput(e.target.value)}
          />
          <Btn size="sm" type="submit" disabled={atLimit || !manualInput.trim()}>
            Add Mention
          </Btn>
        </form>
      )}
    </div>
  );
}
