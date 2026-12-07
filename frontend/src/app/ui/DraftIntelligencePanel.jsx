import { useState } from "react";
import Icon from "./Icon";
import { Btn, Pill, Spinner, cx } from "./kit";
import { evaluateDraftIntelligence } from "../api";

/**
 * Pre-Publication AI Content Intelligence Panel
 * Evaluates the current draft against the project's Content Learning Profile
 * and optional user-selected Reference Post, offering non-destructive 1-click Apply buttons.
 */
export default function DraftIntelligencePanel({
  productId,
  platform = "instagram",
  draft = {},
  referencePost = null,
  disabled = false,
  onApplyHook,
  onApplyCaption,
  onApplyCta,
  onApplyHashtags,
}) {
  const [loading, setLoading] = useState(false);
  const [evaluation, setEvaluation] = useState(null);
  const [error, setError] = useState("");
  const [appliedKeys, setAppliedKeys] = useState({});

  const runEval = async () => {
    setLoading(true);
    setError("");
    setAppliedKeys({});
    try {
      const res = await evaluateDraftIntelligence({
        productId,
        platform,
        draft,
        referencePostId: referencePost?.analysisId || referencePost?.sourcePostId || null,
        referencePost,
      });
      setEvaluation(res?.data || null);
    } catch (err) {
      setError(err.message || "Failed to evaluate draft.");
    } finally {
      setLoading(false);
    }
  };

  const markApplied = (key, fn, val) => {
    if (!val || disabled) return;
    fn?.(val);
    setAppliedKeys((prev) => ({ ...prev, [key]: true }));
  };

  return (
    <div
      style={{
        display: "grid",
        gap: 12,
        padding: 16,
        background: "linear-gradient(180deg, rgba(91,76,246,0.04) 0%, #fff 100%)",
        borderRadius: 16,
        border: "1px solid rgba(91, 76, 246, 0.25)",
      }}
    >
      <div className="row between wrap" style={{ gap: 10 }}>
        <div>
          <label className="strong" style={{ fontSize: 14, display: "flex", alignItems: "center", gap: 6 }}>
            <Icon name="brain" size={16} style={{ color: "var(--sa-primary)" }} />
            AI Content Intelligence Review
            {evaluation?.readinessScore != null && (
              <Pill tone={evaluation.readinessScore >= 80 ? "green" : evaluation.readinessScore >= 65 ? "amber" : "red"}>
                Score: {evaluation.readinessScore}/100
              </Pill>
            )}
          </label>
          <span className="small muted">
            {referencePost
              ? "Compares this new post against your selected previous post & learning profile"
              : "Compares this draft against your project's historical post performance"}
          </span>
        </div>

        <Btn
          size="sm"
          variant="soft"
          icon="sparkles"
          loading={loading}
          disabled={disabled}
          onClick={runEval}
        >
          {evaluation ? "Re-Evaluate Draft" : "Check Against History"}
        </Btn>
      </div>

      {loading && (
        <div className="row small muted" style={{ gap: 8 }}>
          <Spinner size={14} />
          Comparing draft against previous weaknesses & winning patterns…
        </div>
      )}

      {error && <p className="small red" style={{ margin: 0 }}>{error}</p>}

      {!loading && evaluation && (
        <div style={{ display: "grid", gap: 12 }}>
          <div style={{ fontSize: 13, fontWeight: 500, color: "var(--sa-ink)", background: "#fff", padding: "10px 12px", borderRadius: 10, border: "1px solid var(--sa-border)" }}>
            {evaluation.verdict}
          </div>

          {/* Comparison Checklist */}
          {evaluation.comparisonChecklist?.length > 0 && (
            <div style={{ display: "grid", gap: 6 }}>
              {evaluation.comparisonChecklist.map((item, idx) => (
                <div
                  key={idx}
                  className="row between wrap"
                  style={{ gap: 8, padding: "8px 10px", background: "#fff", borderRadius: 10, border: "1px solid var(--sa-border)" }}
                >
                  <div className="row" style={{ gap: 8, flex: "1 1 200px" }}>
                    <Pill tone={item.status === "improved" ? "green" : item.status === "needs_work" ? "amber" : "blue"}>
                      {item.status === "improved" ? "Improved" : item.status === "needs_work" ? "Needs Work" : "Good"}
                    </Pill>
                    <b style={{ fontSize: 12.5 }}>{item.area}:</b>
                    <span className="small muted">{item.explanation}</span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Non-Destructive Suggested Improvements */}
          <div style={{ display: "grid", gap: 8 }}>
            <span className="small strong">Suggested Improvements (Click Apply to use — never overwrites automatically):</span>

            {evaluation.suggestions?.hookRewrite && (
              <div style={{ background: "#fff", border: "1px solid var(--sa-border)", borderRadius: 12, padding: "10px 12px", display: "grid", gap: 6 }}>
                <div className="row between wrap" style={{ gap: 8 }}>
                  <span className="small strong">Stronger Hook Suggestion</span>
                  <Btn
                    size="sm"
                    variant={appliedKeys.hook ? "outline" : "primary"}
                    disabled={disabled || appliedKeys.hook}
                    onClick={() => markApplied("hook", onApplyHook, evaluation.suggestions.hookRewrite)}
                  >
                    {appliedKeys.hook ? "✓ Applied" : "Apply Hook"}
                  </Btn>
                </div>
                <p className="small" style={{ margin: 0 }}>{evaluation.suggestions.hookRewrite}</p>
              </div>
            )}

            {evaluation.suggestions?.captionImprovement && (
              <div style={{ background: "#fff", border: "1px solid var(--sa-border)", borderRadius: 12, padding: "10px 12px", display: "grid", gap: 6 }}>
                <div className="row between wrap" style={{ gap: 8 }}>
                  <span className="small strong">Improved Caption Version</span>
                  <Btn
                    size="sm"
                    variant={appliedKeys.caption ? "outline" : "primary"}
                    disabled={disabled || appliedKeys.caption}
                    onClick={() => markApplied("caption", onApplyCaption, evaluation.suggestions.captionImprovement)}
                  >
                    {appliedKeys.caption ? "✓ Applied" : "Apply Caption"}
                  </Btn>
                </div>
                <p className="small muted" style={{ margin: 0, whiteSpace: "pre-line", maxHeight: 140, overflow: "auto" }}>
                  {evaluation.suggestions.captionImprovement}
                </p>
              </div>
            )}

            {evaluation.suggestions?.ctaSuggestion && (
              <div style={{ background: "#fff", border: "1px solid var(--sa-border)", borderRadius: 12, padding: "10px 12px", display: "grid", gap: 6 }}>
                <div className="row between wrap" style={{ gap: 8 }}>
                  <span className="small strong">High-Engagement CTA Suggestion</span>
                  <Btn
                    size="sm"
                    variant={appliedKeys.cta ? "outline" : "primary"}
                    disabled={disabled || appliedKeys.cta}
                    onClick={() => markApplied("cta", onApplyCta, evaluation.suggestions.ctaSuggestion)}
                  >
                    {appliedKeys.cta ? "✓ Applied" : "Apply CTA"}
                  </Btn>
                </div>
                <p className="small" style={{ margin: 0 }}>{evaluation.suggestions.ctaSuggestion}</p>
              </div>
            )}

            {evaluation.suggestions?.hashtags?.length > 0 && onApplyHashtags && (
              <div style={{ background: "#fff", border: "1px solid var(--sa-border)", borderRadius: 12, padding: "10px 12px", display: "grid", gap: 6 }}>
                <div className="row between wrap" style={{ gap: 8 }}>
                  <span className="small strong">Recommended Hashtags</span>
                  <Btn
                    size="sm"
                    variant={appliedKeys.tags ? "outline" : "primary"}
                    disabled={disabled || appliedKeys.tags}
                    onClick={() => markApplied("tags", onApplyHashtags, evaluation.suggestions.hashtags)}
                  >
                    {appliedKeys.tags ? "✓ Applied" : "Apply Hashtags"}
                  </Btn>
                </div>
                <div className="row wrap" style={{ gap: 6 }}>
                  {evaluation.suggestions.hashtags.map((t) => (
                    <span key={t} className="sa-igtag on">{t.startsWith("#") ? t : `#${t}`}</span>
                  ))}
                </div>
              </div>
            )}

            {evaluation.suggestions?.visualTip && (
              <div className="small muted" style={{ background: "rgba(245, 158, 11, 0.08)", border: "1px solid rgba(245, 158, 11, 0.25)", borderRadius: 10, padding: "8px 12px" }}>
                <b style={{ color: "#b45309" }}>Visual / Format Tip:</b> {evaluation.suggestions.visualTip}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
