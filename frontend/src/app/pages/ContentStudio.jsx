// ─────────────────────────────────────────────────────────────
// ContentStudio.jsx — Streamlined AI Content Studio in 3 Visible Steps:
//   1. Prompt & Channels: user writes prompt, picks platform (mandatory), format & media mode
//   2. AI & Research: automated behind-the-scenes pipeline (Optimize -> JSON -> Platform Research -> Draft)
//   3. Review, Media & Publish: complete review interface (phone preview, caption editor, real hashtags,
//      add image from machine OR AI-generated image, approve, publish now or schedule for later)
//
// Plus "Make Your Project" RAG system:
//   User enters project name, description & optional website link.
//   The AI crawls the website, extracts catalog & tone, and builds a dedicated Markdown knowledge base.
// ─────────────────────────────────────────────────────────────
import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import Icon, { PlatformIcon } from "../ui/Icon";
import { Avatar, Btn, Card, Field, Modal, Pill, Segmented, Spinner, cx, gradientFor, useToast } from "../ui/kit";
import FlowSteps from "../ui/FlowSteps";
import PhonePreview from "../ui/PhonePreview";
import ImageGenerator from "../ui/ImageGenerator";
import YouTubeThumbnailModal from "../ui/YouTubeThumbnailModal";
import ScheduleFields from "../ui/ScheduleFields";
import ProjectSelectorHub from "../ui/ProjectSelectorHub";
import CreateProjectModal from "../ui/CreateProjectModal";
import BrandKnowledgeModal from "../ui/BrandKnowledgeModal";
import WeeklyPlannerView from "../ui/WeeklyPlannerView";
import MentionAccountsBox from "../ui/MentionAccountsBox";
import DraftIntelligencePanel from "../ui/DraftIntelligencePanel";
import { useWorkspace } from "../store";
import {
  STUDIO_PLATFORMS,
  createBrief,
  getIntelligencePosts,
  postApi,
  readStudioFlow,
  saveStudioFlow,
  searchHashtags,
} from "../api";
import {
  PLATFORM_META,
  STATUS_META,
  TYPE_META,
  coverText,
  defaultSchedule,
  editorPath,
  formatSchedule,
  fromScheduleInputs,
  hasUpcomingSchedule,
  postTitle,
  publishInfo,
  scheduleError,
  timeUntil,
  typeLabel,
} from "../postUtils";

const STEPS = [
  { label: "1 · Prompt & Channels", sub: "Prompt, channels & format" },
  { label: "2 · AI & Research", sub: "Automated behind the scenes" },
  { label: "3 · Review & Publish", sub: "Approve, media & publish" },
];

const FORMAT_OPTIONS = [
  { key: "image", label: "Single Image Post", icon: "image", desc: "High-impact feed photo" },
  { key: "carousel", label: "Carousel", icon: "carousel", desc: "Swipeable multi-slide guide" },
  { key: "reel", label: "Video / Reel", icon: "video", desc: "Engaging short-form video" },
  { key: "text", label: "Text Post", icon: "pen", desc: "Facebook conversation post", fbOnly: true },
];

const YOUTUBE_FORMAT_OPTIONS = [
  { key: "short", label: "YouTube Short", icon: "video", desc: "Vertical 9:16 viral short video" },
  { key: "video", label: "Standard Video", icon: "video", desc: "Horizontal 16:9 full-length video" },
];

const MEDIA_MODES = [
  { key: "ai", label: "AI Generated Image", icon: "sparkles", desc: "Auto-generate visual with AI" },
  { key: "machine", label: "Upload from Machine", icon: "upload", desc: "Upload image/video from your device" },
  { key: "review", label: "Custom / Review Later", icon: "pen", desc: "Decide in the review step" },
];

const QUICK_PROMPTS = [
  "Highlight our best-selling product and why customers love it",
  "Share a behind-the-scenes look at our quality and craftsmanship",
  "Announce a limited-time special offer with a strong call-to-action",
  "Address a common customer problem and how our product solves it",
];

const QUICK_REVISE = [
  { label: "Shorten", prompt: "Make the caption about 40% shorter. Keep the hook and CTA." },
  { label: "Catchy hook", prompt: "Rewrite the first line as a scroll-stopping hook that opens with a number or strong question." },
  { label: "Translate to Hinglish", prompt: "Translate the caption to Hinglish (Hindi written in Latin script), keep hashtags." },
  { label: "More emoji", prompt: "Add relevant emojis to the caption to make it more engaging without overdoing it." },
];

const EMPTY = {
  step: 0,
  prompt: "",
  platform: "instagram",
  format: "image",
  mediaMode: "ai",
  preparedMedia: [],
  useLiveHashtags: true,
  brief: null,
  usage: null,
  research: null,
  post: null,
  postUsage: null,
  error: "",
  researchJob: null,
  draft: null,
  referencePost: null,
};

const POLL_MS = 1500;
const POLL_TIMEOUT_MS = 10 * 60 * 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fmtTokens = (n) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n || 0));
const platformOf = (key) => STUDIO_PLATFORMS.find((p) => p.key === key);

export default function ContentStudio() {
  const { current, products, productsLoading, online, upsertPost, addProduct, selectProduct, refreshProducts } = useWorkspace();
  const toast = useToast();
  const navigate = useNavigate();
  const pid = current?._id;

  const [flow, setFlowState] = useState(() => ({ ...EMPTY, ...(readStudioFlow(pid) || {}) }));
  const [refPickerOpen, setRefPickerOpen] = useState(false);
  const [refPosts, setRefPosts] = useState([]);
  const [refLoading, setRefLoading] = useState(false);

  useEffect(() => {
    if (!pid) return;
    try {
      const raw = sessionStorage.getItem(`sociva.studioRefPost.${pid}`);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      sessionStorage.removeItem(`sociva.studioRefPost.${pid}`);
      if (parsed) {
        setFlowState((prev) => {
          const next = { ...prev, referencePost: parsed };
          saveStudioFlow(pid, next);
          return next;
        });
      }
    } catch {
      // ignore storage errors
    }
  }, [pid]);

  const openRefPicker = async () => {
    if (!pid) {
      toast("Please select a project first.", "error");
      return;
    }
    setRefPickerOpen(true);
    setRefLoading(true);
    try {
      const res = await getIntelligencePosts(pid, flow.platform || "instagram");
      setRefPosts(res?.data || []);
    } catch (e) {
      toast(e.message || "Could not load published posts for this project.", "error");
    } finally {
      setRefLoading(false);
    }
  };
  const [busy, setBusy] = useState(""); // "pipeline" | "revise" | "approve" | "publish" | "schedule" | "upload"
  const [uploadingFile, setUploadingFile] = useState(null);
  const [pipelineStage, setPipelineStage] = useState(0); // 1: optimize, 2: brief, 3: research, 4: post
  const [genOpen, setGenOpen] = useState(false);
  const [view, setView] = useState("feed");
  const [placement, setPlacement] = useState("feed"); // "feed" | "story" | "both"
  const [when, setWhen] = useState({ mode: "now", date: "", time: "" });
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [customTagInput, setCustomTagInput] = useState("");
  const fileInputRef = useRef(null);
  const run = useRef(0);

  // Project & Knowledge Modals
  const [projectModalOpen, setProjectModalOpen] = useState(false);
  const [knowledgeModalOpen, setKnowledgeModalOpen] = useState(false);
  const [studioMode, setStudioMode] = useState("single");

  // Prompt Required Popup Modal & Validation State
  const [promptModalOpen, setPromptModalOpen] = useState(false);
  const [promptError, setPromptError] = useState(false);
  const [popupPrompt, setPopupPrompt] = useState("");
  const promptInputRef = useRef(null);

  const brandName = current?.aiProfile?.name || current?.name || current?.rawInput?.slice(0, 24) || "Your Project";



  const setFlow = (patch) => setFlowState((f) => ({ ...f, ...patch }));

  useEffect(() => () => { run.current++; }, []);
  useEffect(() => {
    run.current++;
    const saved = readStudioFlow(pid);
    if (saved) setFlowState({ ...EMPTY, ...saved });
    else setFlowState((f) => ({ ...EMPTY, platform: f.platform || "instagram" }));
  }, [pid]);
  useEffect(() => { saveStudioFlow(pid, flow); }, [pid, flow]);

  // Open "Make Your Project" modal automatically if no products exist
  useEffect(() => {
    if (!productsLoading && online && (!products || products.length === 0)) {
      setProjectModalOpen(true);
    }
  }, [productsLoading, products, online]);

  const { step, brief, research, post, platform: currentPlatformKey } = flow;
  const platform = platformOf(currentPlatformKey) || STUDIO_PLATFORMS[0];
  const offline = online === false;
  const activePost = post || null;
  const content = activePost?.content || {};
  const media = activePost?.media || [];
  const pm = PLATFORM_META[platform.key] || PLATFORM_META.instagram;
  const choosePlacement = (next) => {
    setPlacement(next);
    if (next === "feed" || next === "story") setView(next);
  };
  const whereLabel =
    platform.key === "youtube"
      ? (activePost?.contentType === "short" || flow.format === "short" ? "YouTube Shorts" : "YouTube Channel")
      : placement === "story"
        ? "Story"
        : placement === "both"
          ? "Feed & Story"
          : "Feed";

  /** Poll a research job until it finishes */
  const pollJob = async (api, jobId, myRun) => {
    const end = Date.now() + POLL_TIMEOUT_MS;
    let misses = 0;
    while (run.current === myRun) {
      try {
        const job = (await api.getResearchJob(jobId)).data;
        misses = 0;
        if (run.current !== myRun) return null;
        setFlow({ researchJob: job });
        if (job.state === "completed" || job.state === "failed") return job;
      } catch (e) {
        if (++misses >= 5) throw e;
      }
      if (Date.now() > end) throw new Error("Research is taking too long — try again.");
      await sleep(POLL_MS);
    }
    return null;
  };

  const handleGenerateClick = () => {
    const p = (flow.prompt || "").trim();
    if (p.length < 10) {
      setPromptError(true);
      setPopupPrompt(flow.prompt || "");
      setPromptModalOpen(true);
      toast("Prompt field is required to generate a post.", "error");
      promptInputRef.current?.focus();
      return;
    }
    if (!flow.platform) {
      toast("Please select a publishing channel (Instagram or Facebook).", "error");
      return;
    }
    if (!platform?.live) {
      toast(`${platform?.label || "Selected"} post generation is coming soon. Please select Instagram or Facebook.`, "error");
      return;
    }
    setPromptError(false);
    runAutomatedPipeline();
  };

  const handleModalSubmit = (e) => {
    e?.preventDefault();
    const finalPrompt = (popupPrompt || "").trim();
    if (finalPrompt.length < 10) {
      toast("Please write at least 10 characters in your prompt.", "error");
      return;
    }
    setFlow({ prompt: finalPrompt });
    setPromptError(false);
    setPromptModalOpen(false);
    runAutomatedPipeline(finalPrompt);
  };

  /* ─────────────────────────────────────────────────────────────
     AUTOMATED PIPELINE: Runs Step 2 behind the scenes without user stopping
     Optimizes -> Builds JSON brief -> Runs platform research -> Writes post
     ───────────────────────────────────────────────────────────── */
  const runAutomatedPipeline = async (overridePrompt) => {
    const activePrompt = (typeof overridePrompt === "string" ? overridePrompt : flow.prompt || "").trim();
    if (activePrompt.length < 10) {
      setPromptError(true);
      setPopupPrompt(flow.prompt || "");
      setPromptModalOpen(true);
      toast("Prompt field is required. Please write at least 10 characters.", "error");
      promptInputRef.current?.focus();
      return;
    }
    if (!flow.platform) {
      toast("Please select a platform.", "error");
      return;
    }
    if (!platform?.live) {
      toast(`${platform.label} post generation is coming soon. Please select Instagram or Facebook.`, "error");
      return;
    }

    const myRun = ++run.current;
    setBusy("pipeline");
    setFlow({ step: 1, error: "", researchJob: null, draft: null, prompt: activePrompt });

    try {
      // Stage 1 & 2: Prompt optimization + JSON brief
      setPipelineStage(1);
      const briefRes = await createBrief({ productId: pid, userPrompt: activePrompt });
      if (run.current !== myRun) return;
      const optimizedBrief = briefRes.data;
      setFlow({ brief: optimizedBrief, usage: briefRes.usage, rag: briefRes.rag });

      setPipelineStage(2);
      await sleep(300);

      // Stage 3 & 4: Platform Research + Post Generation
      setPipelineStage(3);
      const api = postApi(platform.key);

      let generatedPostDoc = null;
      let finalResearch = null;

      if (platform.key === "instagram") {
        // Fast path: start research job and concurrently generate draft
        const started = (await api.startResearchJob({ productId: pid, brief: optimizedBrief })).data;
        setFlow({ researchJob: { jobId: started.jobId, mode: started.mode, state: "waiting" } });

        setPipelineStage(4);
        const draftPromise = api.generatePost({
          productId: pid,
          brief: optimizedBrief,
          contentType: flow.format,
          deferResearch: true,
          referencePost: flow.referencePost || null,
        }).then((g) => {
          if (run.current === myRun) setFlow({ draft: g.data, postUsage: g.usage });
          return g;
        });

        const jobPromise = pollJob(api, started.jobId, myRun);
        const [g, job] = await Promise.all([draftPromise, jobPromise]);
        if (!job || run.current !== myRun) return;

        generatedPostDoc = g.data;
        finalResearch = job.state === "completed" ? job.result : { hashtags: [], mediaAnalyzed: 0, error: job.failedReason };
        setFlow({ research: finalResearch });

        if (job.state === "completed") {
          const r = await api.applyLiveHashtags(generatedPostDoc._id, { jobId: started.jobId });
          generatedPostDoc = r.data;
        }
      } else if (platform.key === "youtube") {
        // YouTube path: generate viral hooks, CTR titles, SEO description & thumbnail concept
        setPipelineStage(3);
        await sleep(300);
        setPipelineStage(4);
        const g = await api.generatePost({
          productId: pid,
          brief: optimizedBrief,
          contentType: flow.format === "video" ? "video" : "short",
          userPrompt: activePrompt,
        });
        generatedPostDoc = g.data;
      } else {
        // Facebook path
        const res = (await api.researchBrief({ productId: pid, brief: optimizedBrief })).data;
        finalResearch = res;
        setFlow({ research: res });

        setPipelineStage(4);
        const g = await api.generatePost({
          productId: pid,
          brief: optimizedBrief,
          research: res,
          contentType: flow.format,
          referencePost: flow.referencePost || null,
        });
        generatedPostDoc = g.data;
      }

      if (run.current !== myRun) return;

      // Auto-pair prepared media if user created/selected it in Step 1
      if (flow.preparedMedia && flow.preparedMedia.length > 0) {
        try {
          const patch = platform.key === "youtube"
            ? (flow.preparedMedia[0].type === "video"
              ? { video: flow.preparedMedia[0] }
              : { thumbnail: { url: flow.preparedMedia[0].url, source: "ai" } })
            : { content: generatedPostDoc.content, media: flow.preparedMedia };
          const updateRes = await api.updatePost(generatedPostDoc._id, patch);
          if (updateRes?.data) generatedPostDoc = updateRes.data;
        } catch (e) {
          console.warn("Failed to attach prepared media:", e.message);
        }
      }

      upsertPost(generatedPostDoc);
      setFlow({
        research: finalResearch,
        post: generatedPostDoc,
        step: 2, // Auto transition to Review & Publish!
      });
      toast(`Your ${platform.label} post is ready with visual & copy!`, "success");
    } catch (e) {
      setFlow({ error: e.message || "Failed to generate post. Please try again." });
      toast(e.message, "error");
    } finally {
      setBusy("");
    }
  };

  /* ─────────────────────────────────────────────────────────────
     Review Step Functions: Edit, Revise, Upload, Media, Approve, Publish
     ───────────────────────────────────────────────────────────── */
  const updateContent = (patch) => {
    if (!activePost) return;
    const nextContent = { ...content, ...patch };
    const updatedPost = { ...activePost, content: nextContent };
    setFlow({ post: updatedPost });
  };

  const savePostChanges = async (notify = true) => {
    if (!activePost) return;
    setBusy("save");
    try {
      const api = postApi(platform.key);
      const r = await api.updatePost(activePost._id, { content, media });
      setFlow({ post: r.data });
      upsertPost(r.data);
      if (notify) toast("Post saved successfully", "success");
    } catch (e) {
      toast(e.message, "error");
    } finally {
      setBusy("");
    }
  };

  const handleRevise = async (revisePrompt) => {
    if (!activePost) return;
    setBusy("revise");
    try {
      const api = postApi(platform.key);
      const r = await api.revisePost(activePost._id, revisePrompt, activePost.contentType);
      setFlow({ post: r.data });
      upsertPost(r.data);
      toast("AI revised your post!", "success");
    } catch (e) {
      toast(e.message, "error");
    } finally {
      setBusy("");
    }
  };

  const toggleHashtag = (tag) => {
    const list = content.hashtags || [];
    const cleanTag = tag.startsWith("#") ? tag : `#${tag}`;
    const next = list.includes(cleanTag)
      ? list.filter((t) => t !== cleanTag)
      : [...list, cleanTag].slice(0, pm.maxTags || 6);
    updateContent({ hashtags: next });
  };

  const addCustomHashtag = (e) => {
    e.preventDefault();
    const tag = customTagInput.trim().replace(/^#+/, "");
    if (!tag) return;
    const formatted = `#${tag}`;
    const list = content.hashtags || [];
    if (!list.includes(formatted)) {
      if (list.length >= (pm.maxTags || 6)) {
        toast(`Max ${pm.maxTags || 6} hashtags allowed`, "error");
        return;
      }
      updateContent({ hashtags: [...list, formatted] });
      setCustomTagInput("");
    }
  };

  const handleFileUpload = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    setUploadingFile({ name: f.name, type: f.type, size: f.size });
    setBusy("upload");
    try {
      const api = postApi(platform.key);
      const r = await api.uploadMedia(f);
      if (activePost) {
        let updatedPost = null;
        if (platform.key === "youtube") {
          const isVid = f.type.startsWith("video/") || r.data.type === "video";
          const patch = isVid ? { video: r.data } : { thumbnail: { url: r.data.url, source: "upload" } };
          const saveRes = await api.updatePost(activePost._id, patch);
          updatedPost = saveRes.data || { ...activePost, ...patch };
          toast(isVid ? "Video file uploaded & attached!" : "Custom thumbnail uploaded & attached!", "success");
        } else {
          const nextMedia = activePost.contentType === "carousel"
            ? [...media, r.data].slice(0, 10)
            : [r.data];
          const saveRes = await api.updatePost(activePost._id, { content, media: nextMedia });
          updatedPost = saveRes.data || { ...activePost, media: nextMedia };
          toast("Media uploaded from machine & saved!", "success");
        }
        setFlow({ post: updatedPost, preparedMedia: [r.data] });
        upsertPost(updatedPost);
      } else {
        setFlow({ preparedMedia: [r.data] });
        toast("File uploaded & ready for your post!", "success");
      }
    } catch (er) {
      toast(er.message, "error");
    } finally {
      setBusy("");
      setUploadingFile(null);
    }
  };

  const handleAiImagesPicked = async (picked) => {
    const list = (Array.isArray(picked) ? picked : [picked]).filter((m) => m?.url);
    if (!list.length) return;
    const items = list.map((m) => ({
      type: "image",
      url: m.url,
      mimeType: m.mimeType || "image/jpeg",
      source: m.source || "upload",
    }));

    if (activePost) {
      try {
        const api = postApi(platform.key);
        let updatedPost = null;
        if (platform.key === "youtube") {
          const patch = { thumbnail: { url: items[0].url, source: "ai" } };
          const saveRes = await api.updatePost(activePost._id, patch);
          updatedPost = saveRes.data || { ...activePost, ...patch };
          toast("AI thumbnail attached to video!", "success");
        } else {
          const nextMedia = activePost.contentType === "carousel"
            ? [...media, ...items].slice(0, 10)
            : items.slice(0, 1);
          const saveRes = await api.updatePost(activePost._id, { content, media: nextMedia });
          updatedPost = saveRes.data || { ...activePost, media: nextMedia };
          toast(`${items.length} AI image${items.length > 1 ? "s" : ""} added & saved!`, "success");
        }
        setFlow({ post: updatedPost, preparedMedia: items });
        upsertPost(updatedPost);
      } catch (er) {
        toast(er.message, "error");
      }
    } else {
      setFlow({ preparedMedia: items });
      toast(`${items.length} AI visual${items.length > 1 ? "s" : ""} attached & ready for post!`, "success");
    }
  };

  const handleRemoveMedia = async (idx) => {
    if (!activePost) return;
    const nextMedia = media.filter((_, i) => i !== idx);
    try {
      const api = postApi(platform.key);
      const saveRes = await api.updatePost(activePost._id, { content, media: nextMedia });
      const updatedPost = saveRes.data || { ...activePost, media: nextMedia };
      setFlow({ post: updatedPost });
      upsertPost(updatedPost);
    } catch (er) {
      toast(er.message, "error");
    }
  };

  const handleApprove = async () => {
    if (!activePost) return;
    setBusy("approve");
    try {
      const api = postApi(platform.key);
      // Ensure media and content are saved to MongoDB first
      await api.updatePost(activePost._id, { content, media });
      const r = await api.approvePost(activePost._id, placement);
      setFlow({ post: r.data });
      upsertPost(r.data);
      toast("Post approved! You can now publish or schedule it.", "success");
    } catch (e) {
      toast(e.message, "error");
    } finally {
      setBusy("");
    }
  };

  const handlePublishNow = async () => {
    if (!activePost) return;
    if (platform.key === "youtube" && !activePost.video?.url) {
      toast("Please upload your MP4 or MOV video file before publishing to YouTube.", "error");
      return;
    }
    setBusy("publish");
    try {
      const api = postApi(platform.key);
      const patch = platform.key === "youtube"
        ? { content, video: activePost.video, thumbnail: activePost.thumbnail }
        : { content, media };
      await api.updatePost(activePost._id, patch);
      await api.approvePost(activePost._id, placement);
      const r = await api.publishPost(activePost._id, placement);
      setFlow({ post: r.data });
      upsertPost(r.data);
      toast(
        platform.key === "youtube"
          ? "Video successfully published to your YouTube channel!"
          : `Post successfully published to your ${pm.where[placement]}!`,
        "success"
      );
    } catch (e) {
      toast(e.message, "error");
    } finally {
      setBusy("");
    }
  };

  const handleScheduleSubmit = async () => {
    const bad = scheduleError(when);
    if (bad) { toast(bad, "error"); return; }
    const at = fromScheduleInputs(when);
    if (!activePost) return;
    if (platform.key === "youtube" && !activePost.video?.url) {
      toast("Please upload your MP4 or MOV video file before scheduling.", "error");
      return;
    }

    setBusy("schedule");
    try {
      const api = postApi(platform.key);
      const patch = platform.key === "youtube"
        ? { content, video: activePost.video, thumbnail: activePost.thumbnail }
        : { content, media };
      await api.updatePost(activePost._id, patch);
      await api.approvePost(activePost._id, placement);
      const r = await api.schedulePost(activePost._id, at.toISOString(), placement);
      setFlow({ post: r.data });
      upsertPost(r.data);
      setScheduleModalOpen(false);
      toast(`Post scheduled for ${formatSchedule(r.data.scheduledAt)}!`, "success");
    } catch (e) {
      toast(e.message, "error");
    } finally {
      setBusy("");
    }
  };

  const restart = () => {
    run.current++;
    setPromptError(false);
    setPromptModalOpen(false);
    setFlowState({ ...EMPTY, platform: flow.platform || "instagram" });
  };


  const totalTokens =
    (flow.usage?.promptTokens || 0) +
    (flow.usage?.completionTokens || 0) +
    (flow.postUsage?.promptTokens || 0) +
    (flow.postUsage?.completionTokens || 0);

  const realHashtagPool = useMemo(() => {
    const list = research?.hashtags || [];
    return list.map((h) => (typeof h === "string" ? h : h.hashtag || "")).filter(Boolean);
  }, [research]);

  return (
    <div className="sa-studio" style={{ maxWidth: 1080, margin: "0 auto" }}>
      {/* ───── Project Selector Hub ───── */}
      <ProjectSelectorHub
        current={current}
        products={products}
        onSelect={(id) => selectProduct(id)}
        onNewProject={() => setProjectModalOpen(true)}
        title="AI Content Studio · Choose Project"
        subtitle="Select a project below to write high-converting posts. Prompts, voice, and RAG knowledge automatically sync to the chosen project."
        actionText="+ New Project"
      />

      {/* ───── Selected Project Details Card ───── */}
      {current && (
        <Card style={{ marginBottom: 24, padding: "20px 24px", border: "1px solid var(--sa-border)", background: "var(--sa-card-bg)" }}>
          <div className="row between wrap" style={{ gap: 14, alignItems: "flex-start", marginBottom: 14 }}>
            <div className="row" style={{ gap: 14, alignItems: "center" }}>
              <Avatar name={brandName} size={48} />
              <div>
                <div className="row wrap" style={{ gap: 8, alignItems: "center" }}>
                  <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>{brandName}</h3>
                  {current.aiProfile?.category && (
                    <Pill tone="blue">{current.aiProfile.category}</Pill>
                  )}
                  {current.websiteUrl && (
                    <a
                      href={current.websiteUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ textDecoration: "none" }}
                    >
                      <Pill tone="green" icon="globe">
                        {current.websiteUrl.replace(/^https?:\/\//, "").replace(/\/$/, "")} ↗
                      </Pill>
                    </a>
                  )}
                </div>
                <p className="small muted" style={{ margin: "4px 0 0" }}>
                  Active project context for AI drafting, platform research, and RAG retrieval
                </p>
              </div>
            </div>

            <div className="row wrap" style={{ gap: 8 }}>
              <Btn
                icon="book"
                variant="ghost"
                size="sm"
                onClick={() => setKnowledgeModalOpen(true)}
              >
                Manage Brain ({current.chunkCount || current.knowledgeChunks?.length || (current.knowledgeMd ? 1 : 0)} Chunks)
              </Btn>
              <Btn
                icon="plus"
                variant="outline"
                size="sm"
                onClick={() => setKnowledgeModalOpen(true)}
              >
                + Add Context
              </Btn>
              {step > 0 && (
                <Btn icon="refresh" size="sm" onClick={restart} disabled={!!busy}>
                  Start over
                </Btn>
              )}
            </div>
          </div>
        </Card>
      )}

      {/* ───── Studio Mode Switcher: Single Post vs Weekly Sprint ───── */}
      <div
        className="row between wrap"
        style={{
          background: "var(--sa-card-bg, #fff)",
          border: "1px solid var(--sa-border)",
          borderRadius: 16,
          padding: "6px 8px",
          marginBottom: 20,
          alignItems: "center",
          gap: 12,
          boxShadow: "0 2px 8px rgba(0,0,0,0.02)",
        }}
      >
        <div className="row wrap" style={{ gap: 6 }}>
          <button
            type="button"
            onClick={() => setStudioMode("single")}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
              padding: "9px 18px",
              borderRadius: 12,
              border: "none",
              background: studioMode === "single" ? "var(--sa-primary, #5b4cf6)" : "transparent",
              color: studioMode === "single" ? "#fff" : "inherit",
              fontWeight: 700,
              fontSize: 13.5,
              cursor: "pointer",
              transition: "all 0.15s ease",
            }}
          >
            <Icon name="pen" size={16} /> Single Post Studio
          </button>

          <button
            type="button"
            onClick={() => setStudioMode("weekly")}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
              padding: "9px 18px",
              borderRadius: 12,
              border: "none",
              background: studioMode === "weekly" ? "var(--sa-primary, #5b4cf6)" : "transparent",
              color: studioMode === "weekly" ? "#fff" : "inherit",
              fontWeight: 700,
              fontSize: 13.5,
              cursor: "pointer",
              transition: "all 0.15s ease",
            }}
          >
            <Icon name="calendar" size={16} /> 7-Day Weekly Sprint (Batch Planner)
            <span
              style={{
                background: studioMode === "weekly" ? "rgba(255,255,255,0.25)" : "#10b981",
                color: "#fff",
                borderRadius: 10,
                padding: "2px 7px",
                fontSize: 10,
                fontWeight: 800,
              }}
            >
              NEW
            </span>
          </button>
        </div>

        <span className="small muted" style={{ paddingRight: 8 }}>
          {studioMode === "single"
            ? "Craft and publish a high-impact individual post"
            : "Plan & generate 7 days of varied content concurrently in ~30s"}
        </span>
      </div>

      {studioMode === "weekly" ? (
        <WeeklyPlannerView />
      ) : (
        <>
          {/* ───── 3-Step Navigation Bar ───── */}
          <FlowSteps
            steps={STEPS}
            current={step}
            reached={step}
            onStep={busy ? undefined : (i) => setFlow({ step: i })}
          />

          {/* ═════════════════════════════════════════════════════════════
          STEP 1: PROMPT & CHANNELS (Configure prompt, platform, format, media)
          ═════════════════════════════════════════════════════════════ */}
          {step === 0 && (
            <section className="sa-step-card" style={{ display: "grid", gap: 24 }}>
              <div>
                <h2>1 · Describe your post & configure channels</h2>
                <p className="lead">
                  Enter your prompt, choose your mandatory publishing channel, pick format and media preference.
                  Optimization, platform research, and draft generation run automatically behind the scenes.
                </p>
              </div>



              {/* Prompt Textarea */}
              <div style={{ display: "grid", gap: 8 }}>
                <div className="row between">
                  <label className="strong" style={{ fontSize: 14 }}>
                    Post Prompt & Concept <span className="red">*</span>
                    {promptError && flow.prompt.trim().length < 10 && (
                      <span style={{ color: "#ef4444", fontSize: 12, marginLeft: 8, fontWeight: 500 }}>
                        (Field Required)
                      </span>
                    )}
                  </label>
                  <span className={cx("small", promptError && flow.prompt.trim().length < 10 ? "red" : "muted")}>
                    {flow.prompt.trim().length}/10 min characters
                  </span>
                </div>
                <textarea
                  ref={promptInputRef}
                  className="big"
                  value={flow.prompt}
                  onChange={(e) => {
                    setFlow({ prompt: e.target.value });
                    if (promptError && e.target.value.trim().length >= 10) setPromptError(false);
                  }}
                  aria-label="Product prompt"
                  placeholder="e.g. We sell pure A2 desi cow ghee made with traditional bilona method, ₹899 for 500ml. Highlight the health benefits for families and home cooks, and get more orders."
                  style={promptError && flow.prompt.trim().length < 10 ? {
                    borderColor: "#ef4444",
                    boxShadow: "0 0 0 3px rgba(239, 68, 68, 0.15)",
                  } : undefined}
                />
                {promptError && flow.prompt.trim().length < 10 && (
                  <div style={{ display: "flex", alignItems: "center", gap: 6, color: "#ef4444", fontSize: 12.5, fontWeight: 500 }}>
                    <Icon name="alert" size={14} />
                    <span>Prompt field is required. Please write at least 10 characters to generate post with AI.</span>
                  </div>
                )}
              </div>

              {/* Mandatory Platform Selection */}
              <div style={{ display: "grid", gap: 10 }}>
                <label className="strong" style={{ fontSize: 14 }}>
                  Publishing Channel <span className="red">*</span> (Mandatory)
                </label>
                <div className="sa-pcards" role="radiogroup" aria-label="Platform">
                  {STUDIO_PLATFORMS.map((p) => {
                    const isSelected = flow.platform === p.key;
                    return (
                      <button
                        key={p.key}
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        disabled={!p.live}
                        className={cx("sa-pcard", isSelected && "on")}
                        onClick={() =>
                          setFlow({
                            platform: p.key,
                            format:
                              p.key === "youtube"
                                ? "short"
                                : flow.format === "short" || flow.format === "video"
                                  ? "image"
                                  : flow.format,
                          })
                        }
                      >
                        <PlatformIcon platform={p.key} size={42} radius={12} />
                        <span>{p.label}</span>
                        <small>{p.live ? "Ready" : "Coming soon"}</small>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Post Format Selection */}
              <div style={{ display: "grid", gap: 10 }}>
                <label className="strong" style={{ fontSize: 14 }}>Post Format</label>
                <div className="row wrap" style={{ gap: 10 }}>
                  {(flow.platform === "youtube"
                    ? YOUTUBE_FORMAT_OPTIONS
                    : FORMAT_OPTIONS.filter((f) => !f.fbOnly || flow.platform === "facebook")
                  ).map((fmt) => {
                    const isSelected = flow.format === fmt.key;
                    return (
                      <button
                        key={fmt.key}
                        type="button"
                        className={cx("sa-chip", isSelected && "on")}
                        style={{
                          height: 48,
                          padding: "0 18px",
                          borderRadius: 14,
                          display: "flex",
                          alignItems: "center",
                          gap: 10,
                          cursor: "pointer",
                          border: isSelected ? "1.5px solid var(--sa-primary)" : "1px solid var(--sa-border)",
                          background: isSelected ? "var(--sa-primary-50)" : "#fff",
                        }}
                        onClick={() => setFlow({ format: fmt.key })}
                      >
                        <Icon name={fmt.icon} size={18} />
                        <div style={{ textAlign: "left", lineHeight: 1.2 }}>
                          <b style={{ display: "block", fontSize: 13.5 }}>{fmt.label}</b>
                          <small className="muted" style={{ fontSize: 11 }}>{fmt.desc}</small>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Media & Image Configuration */}
              <div style={{ display: "grid", gap: 12 }}>
                <div className="row between wrap" style={{ gap: 8 }}>
                  <label className="strong" style={{ fontSize: 14 }}>Media / Image Preference</label>
                  {flow.preparedMedia?.length > 0 && (
                    <span className="small" style={{ color: "#10b981", fontWeight: 600 }}>
                      ✓ {flow.preparedMedia.length} visual asset ready
                    </span>
                  )}
                </div>
                <div className="row wrap" style={{ gap: 10 }}>
                  {MEDIA_MODES.map((mm) => {
                    const isSelected = flow.mediaMode === mm.key;
                    return (
                      <button
                        key={mm.key}
                        type="button"
                        className={cx("sa-chip", isSelected && "on")}
                        style={{
                          height: 46,
                          padding: "0 16px",
                          borderRadius: 14,
                          display: "flex",
                          alignItems: "center",
                          gap: 9,
                          cursor: "pointer",
                          border: isSelected ? "1.5px solid var(--sa-primary)" : "1px solid var(--sa-border)",
                          background: isSelected ? "var(--sa-primary-50)" : "#fff",
                        }}
                        onClick={() => setFlow({ mediaMode: mm.key })}
                      >
                        <Icon name={mm.icon} size={16} />
                        <span style={{ fontSize: 13.5, fontWeight: isSelected ? 600 : 500 }}>{mm.label}</span>
                      </button>
                    );
                  })}
                </div>

                {/* AI Image Generation Panel (Step 1 Pre-generation) */}
                {flow.mediaMode === "ai" && (
                  <div style={{ background: "var(--sa-primary-50)", border: "1.5px dashed #c7bbf9", borderRadius: 16, padding: "16px 20px" }}>
                    {flow.preparedMedia?.length > 0 ? (
                      <div className="row wrap between" style={{ gap: 14, alignItems: "center" }}>
                        <div className="row" style={{ gap: 14, alignItems: "center" }}>
                          <img
                            src={flow.preparedMedia[0].url}
                            alt="AI Preview"
                            style={{ width: 72, height: 72, borderRadius: 12, objectFit: "cover", border: "2px solid #fff", boxShadow: "0 2px 8px rgba(0,0,0,0.08)" }}
                          />
                          <div>
                            <div className="row" style={{ gap: 6, alignItems: "center" }}>
                              <span className="strong" style={{ fontSize: 14, color: "var(--sa-ink)" }}>
                                AI Generated Visual Attached
                              </span>
                              <Pill tone="green">Ready</Pill>
                            </div>
                            <p className="small muted" style={{ margin: "4px 0 0" }}>
                              This image will automatically pair with your post copy during Step 2.
                            </p>
                          </div>
                        </div>
                        <div className="row" style={{ gap: 8 }}>
                          <Btn
                            size="sm"
                            variant="primary"
                            icon="sparkles"
                            onClick={() => setGenOpen(true)}
                          >
                            Re-generate / Change
                          </Btn>
                          <Btn
                            size="sm"
                            variant="ghost"
                            onClick={() => setFlow({ preparedMedia: [] })}
                          >
                            Remove
                          </Btn>
                        </div>
                      </div>
                    ) : (
                      <div className="row wrap between" style={{ gap: 14, alignItems: "center" }}>
                        <div>
                          <div className="row" style={{ gap: 8, alignItems: "center" }}>
                            <Icon name="sparkles" size={18} style={{ color: "var(--sa-primary)" }} />
                            <span className="strong" style={{ fontSize: 14.5 }}>
                              Generate Image with AI (Pre-generate now)
                            </span>
                          </div>
                          <p className="small muted" style={{ margin: "4px 0 0", maxWidth: 520, lineHeight: 1.5 }}>
                            Click below to open the AI Image Studio. Customize scene from prompt or place your real product packshot into an AI scene, choose aspect ratio, logo corner, and generate.
                          </p>
                        </div>
                        <Btn
                          variant="grad"
                          icon="sparkles"
                          onClick={() => setGenOpen(true)}
                        >
                          Generate Images with AI
                        </Btn>
                      </div>
                    )}
                  </div>
                )}

                {/* Machine Upload Panel (Step 1 Device Upload) */}
                {flow.mediaMode === "machine" && (
                  <div style={{ background: "var(--sa-bg)", border: "1.5px dashed var(--sa-border)", borderRadius: 16, padding: "16px 20px" }}>
                    {busy === "upload" ? (
                      <div className="row wrap between" style={{ gap: 14, alignItems: "center" }}>
                        <div className="row" style={{ gap: 14, alignItems: "center" }}>
                          <div
                            style={{
                              width: 56,
                              height: 56,
                              borderRadius: 12,
                              background: "rgba(91, 76, 246, 0.08)",
                              color: "var(--sa-primary)",
                              display: "grid",
                              placeItems: "center",
                              flexShrink: 0,
                            }}
                          >
                            <Spinner size={22} />
                          </div>
                          <div>
                            <div className="row" style={{ gap: 8, alignItems: "center" }}>
                              <span className="strong" style={{ fontSize: 14.5 }}>
                                Uploading {uploadingFile?.type?.startsWith("video/") ? "video" : "image"} from device...
                              </span>
                              <Pill tone="violet">Uploading</Pill>
                            </div>
                            <p className="small muted" style={{ margin: "4px 0 0" }}>
                              {uploadingFile?.name ? `${uploadingFile.name}` : "Your file"}
                              {uploadingFile?.size ? ` (${(uploadingFile.size / (1024 * 1024)).toFixed(1)} MB)` : ""}
                              {" "}is being uploaded. Please wait…
                            </p>
                          </div>
                        </div>
                        <Btn variant="outline" loading disabled>
                          Uploading...
                        </Btn>
                      </div>
                    ) : flow.preparedMedia?.length > 0 ? (
                      <div className="row wrap between" style={{ gap: 14, alignItems: "center" }}>
                        <div className="row" style={{ gap: 14, alignItems: "center" }}>
                          {flow.preparedMedia[0].type === "video" || flow.preparedMedia[0].mimeType?.startsWith("video/") ? (
                            <video
                              src={flow.preparedMedia[0].url}
                              muted
                              playsInline
                              style={{ width: 72, height: 72, borderRadius: 12, objectFit: "cover", border: "2px solid #fff", boxShadow: "0 2px 8px rgba(0,0,0,0.08)", background: "#000" }}
                            />
                          ) : (
                            <img
                              src={flow.preparedMedia[0].url}
                              alt="Uploaded Preview"
                              style={{ width: 72, height: 72, borderRadius: 12, objectFit: "cover", border: "2px solid #fff", boxShadow: "0 2px 8px rgba(0,0,0,0.08)" }}
                            />
                          )}
                          <div>
                            <div className="row" style={{ gap: 6, alignItems: "center" }}>
                              <span className="strong" style={{ fontSize: 14 }}>Local Device File Ready</span>
                              <Pill tone="blue">Selected</Pill>
                            </div>
                            <p className="small muted" style={{ margin: "4px 0 0" }}>
                              Will be attached to the post automatically when generated.
                            </p>
                          </div>
                        </div>
                        <div className="row" style={{ gap: 8 }}>
                          <Btn
                            size="sm"
                            variant="outline"
                            icon="upload"
                            loading={busy === "upload"}
                            onClick={() => fileInputRef.current?.click()}
                          >
                            Change File
                          </Btn>
                          <Btn
                            size="sm"
                            variant="ghost"
                            disabled={busy === "upload"}
                            onClick={() => setFlow({ preparedMedia: [] })}
                          >
                            Remove
                          </Btn>
                        </div>
                      </div>
                    ) : (
                      <div className="row wrap between" style={{ gap: 14, alignItems: "center" }}>
                        <div>
                          <span className="strong" style={{ fontSize: 14.5 }}>Upload from your device</span>
                          <p className="small muted" style={{ margin: "4px 0 0" }}>
                            Select a JPEG, PNG photo, or MP4 video from your computer to attach to this post.
                          </p>
                        </div>
                        <Btn
                          variant="outline"
                          icon="upload"
                          loading={busy === "upload"}
                          onClick={() => fileInputRef.current?.click()}
                        >
                          Select File from Device
                        </Btn>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Real Hashtags Toggle */}
              <label className="row" style={{ gap: 10, cursor: "pointer", userSelect: "none" }}>
                <input
                  type="checkbox"
                  checked={flow.useLiveHashtags}
                  onChange={(e) => setFlow({ useLiveHashtags: e.target.checked })}
                  style={{ width: 18, height: 18, accentColor: "var(--sa-primary)" }}
                />
                <span style={{ fontSize: 14 }}>
                  <b>Run Live Platform Hashtag Research</b>
                  <small className="muted" style={{ display: "block" }}>
                    Finds high-performing live hashtags and audience keywords across {platform.label}.
                  </small>
                </span>
              </label>

              {/* AI Content Intelligence: Previous Post Reference Picker (Project-Scoped) */}
              <div
                style={{
                  padding: "14px 16px",
                  borderRadius: 14,
                  border: "1px solid rgba(99,102,241,0.22)",
                  background: "rgba(99,102,241,0.04)",
                  display: "grid",
                  gap: 10,
                }}
              >
                <div className="row between wrap" style={{ gap: 10, alignItems: "center" }}>
                  <div>
                    <div className="row" style={{ gap: 8, alignItems: "center" }}>
                      <Icon name="sparkles" size={16} style={{ color: "var(--sa-primary)" }} />
                      <b style={{ fontSize: 13.5 }}>Improve from Previous Published Post</b>
                      <Pill tone="violet">Project Only</Pill>
                    </div>
                    <small className="muted" style={{ display: "block", marginTop: 2 }}>
                      Pick one published post from <b>{brandName}</b> on the same topic so AI learns its metrics, wins &amp; mistakes.
                    </small>
                  </div>
                  <div className="row" style={{ gap: 8 }}>
                    <Btn size="sm" variant="outline" icon="layers" onClick={openRefPicker}>
                      {flow.referencePost ? "Change Post" : "Select Previous Post"}
                    </Btn>
                    {flow.referencePost && (
                      <Btn size="sm" variant="ghost" onClick={() => setFlow({ referencePost: null })}>
                        Clear
                      </Btn>
                    )}
                  </div>
                </div>

                {flow.referencePost && (
                  <div
                    style={{
                      padding: "10px 12px",
                      borderRadius: 12,
                      background: "#fff",
                      border: "1px solid var(--sa-border)",
                      display: "grid",
                      gap: 6,
                    }}
                  >
                    <div className="row between wrap" style={{ gap: 8, alignItems: "center" }}>
                      <div className="row" style={{ gap: 8, alignItems: "center", minWidth: 0 }}>
                        <PlatformIcon platform={flow.referencePost.platform || platform.key} size={15} />
                        <b style={{ fontSize: 13, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {flow.referencePost.hook || (flow.referencePost.caption || "").split("\n")[0] || "Selected Post"}
                        </b>
                      </div>
                      <div className="row wrap" style={{ gap: 6 }}>
                        {flow.referencePost.analysis?.overallQualityScore != null && (
                          <Pill tone="blue">Quality {flow.referencePost.analysis.overallQualityScore}/100</Pill>
                        )}
                        <Pill tone="gray">❤️ {flow.referencePost.metrics?.likes ?? 0}</Pill>
                        <Pill tone="gray">💬 {flow.referencePost.metrics?.comments ?? 0}</Pill>
                        {flow.referencePost.metrics?.reach != null && (
                          <Pill tone="gray">👁️ {flow.referencePost.metrics.reach}</Pill>
                        )}
                      </div>
                    </div>
                    {flow.referencePost.analysis?.improvements?.length > 0 && (
                      <small className="muted" style={{ fontSize: 12 }}>
                        <b>Focus improvements:</b> {flow.referencePost.analysis.improvements.slice(0, 2).join(" · ")}
                      </small>
                    )}
                  </div>
                )}
              </div>

              {/* Step 1 Footer Action */}
              <div className="sa-step-foot">
                <span className="small muted">
                  {offline
                    ? "The backend is offline — please ensure server is running."
                    : busy === "upload"
                      ? "Uploading your file — please wait until the upload finishes."
                      : flow.prompt.trim().length === 0
                        ? "Prompt is required — click Generate or enter your concept above."
                        : flow.prompt.trim().length < 10
                          ? `Write at least 10 characters to generate post (${flow.prompt.trim().length}/10).`
                          : "Next: AI optimizes prompt, runs platform research, and drafts the post automatically."}
                </span>

                <Btn
                  variant="grad"
                  icon="sparkles"
                  iconRight="arrowRight"
                  size="lg"
                  onClick={handleGenerateClick}
                  loading={busy === "pipeline"}
                  disabled={offline || busy === "upload"}
                >
                  Generate Post with AI
                </Btn>
              </div>
            </section>
          )}

          {/* ═════════════════════════════════════════════════════════════
          STEP 2: AI & RESEARCH (Automated Behind-The-Scenes Pipeline)
          ═════════════════════════════════════════════════════════════ */}
          {step === 1 && (
            <section className="sa-step-card" style={{ padding: 36, textAlign: "center" }}>
              <div style={{ maxWidth: 560, margin: "0 auto", display: "grid", gap: 24 }}>
                <div>
                  <div style={{ width: 64, height: 64, borderRadius: "50%", background: "var(--sa-primary-50)", display: "grid", placeItems: "center", margin: "0 auto 16px" }}>
                    <Spinner size={32} />
                  </div>
                  <h2>2 · AI Research & Generation in Progress</h2>
                  <p className="lead" style={{ margin: "4px 0 0" }}>
                    Running background steps seamlessly. No manual intervention needed — your post will open automatically once ready.
                  </p>
                </div>

                {/* Behind the scenes progress checklist */}
                <div style={{ background: "var(--sa-bg)", borderRadius: 18, padding: 20, textAlign: "left" }}>
                  <ul className="sa-progress" style={{ gap: 12 }}>
                    <li className={cx(pipelineStage >= 1 && "done")}>
                      <span className="dot">
                        {pipelineStage > 1 ? <Icon name="check" size={16} stroke={3} /> : <Spinner size={16} />}
                      </span>
                      <span>
                        <b>Prompt Optimization & Key Concepts</b>
                        <small>Cleaning up prompt and extracting high-converting product keywords</small>
                      </span>
                    </li>

                    <li className={cx(pipelineStage >= 2 && "done")}>
                      <span className="dot">
                        {pipelineStage > 2 ? <Icon name="check" size={16} stroke={3} /> : pipelineStage === 2 ? <Spinner size={16} /> : 2}
                      </span>
                      <span>
                        <b>Compiling JSON Brief</b>
                        <small>Structuring audience, angle, value propositions & call-to-action</small>
                      </span>
                    </li>

                    <li className={cx(pipelineStage >= 3 && "done")}>
                      <span className="dot">
                        {pipelineStage > 3 ? <Icon name="check" size={16} stroke={3} /> : pipelineStage === 3 ? <Spinner size={16} /> : 3}
                      </span>
                      <span>
                        <b>Platform Research ({platform.label})</b>
                        <small>Reading live platform hashtags and analyzing top viral content formats</small>
                      </span>
                    </li>

                    <li className={cx(pipelineStage >= 4 && "done")}>
                      <span className="dot">
                        {activePost ? <Icon name="check" size={16} stroke={3} /> : pipelineStage === 4 ? <Spinner size={16} /> : 4}
                      </span>
                      <span>
                        <b>Drafting Creative Copy & Assembling Visuals</b>
                        <small>
                          {flow.preparedMedia?.length
                            ? "Post copy generated and visual asset automatically paired"
                            : "Composing attention-grabbing hook, caption, hashtags and image concept"}
                        </small>
                      </span>
                    </li>
                  </ul>
                </div>

                {flow.rag && (
                  <div style={{ background: "var(--sa-primary-50)", border: "1px solid #e0d8fe", borderRadius: 14, padding: "12px 16px", textAlign: "left" }}>
                    <div className="row" style={{ gap: 8, alignItems: "center", marginBottom: 4 }}>
                      <Icon name="sparkles" size={16} style={{ color: "var(--sa-primary)" }} />
                      <span className="small strong" style={{ color: "var(--sa-primary-dark, #4338ca)" }}>
                        Semantic RAG Context Injected
                      </span>
                    </div>
                    <div className="small muted" style={{ lineHeight: 1.5 }}>
                      Retrieved {flow.rag.retrievedChunks?.length || 0} discrete knowledge chunks
                      {flow.rag.tokensSaved > 0 && ` · Saved approx ~${flow.rag.tokensSaved} prompt tokens`}
                    </div>
                  </div>
                )}

                {flow.error && (
                  <div className="sa-banner tone-red" style={{ padding: 14 }}>
                    <Icon name="alert" />
                    <span className="grow small" style={{ textAlign: "left" }}>{flow.error}</span>
                    <Btn size="sm" variant="primary" icon="refresh" onClick={runAutomatedPipeline}>Try Again</Btn>
                  </div>
                )}

                <div className="row center" style={{ gap: 12 }}>
                  <Btn icon="arrowLeft" onClick={() => setFlow({ step: 0 })}>Back to Prompt</Btn>
                  {activePost && (
                    <Btn variant="primary" iconRight="arrowRight" onClick={() => setFlow({ step: 2 })}>
                      View Post Review
                    </Btn>
                  )}
                </div>
              </div>
            </section>
          )}

          {/* ═════════════════════════════════════════════════════════════
          STEP 3: REVIEW, MEDIA & PUBLISH (Interactive Review & Actions)
          ═════════════════════════════════════════════════════════════ */}
          {step === 2 && activePost && (
            <section className="sa-step-card" style={{ padding: 24 }}>
              {/* Top Review Bar */}
              <div className="row between wrap" style={{ gap: 12, marginBottom: 20, paddingBottom: 16, borderBottom: "1px solid var(--sa-border)" }}>
                <div>
                  <div className="row" style={{ gap: 8 }}>
                    <h2>3 · Review & Publish</h2>
                    <Pill tone={STATUS_META[activePost.status]?.tone || "amber"} icon={STATUS_META[activePost.status]?.icon}>
                      {STATUS_META[activePost.status]?.label || "Ready to Review"}
                    </Pill>
                  </div>
                  <p className="small muted" style={{ margin: "4px 0 0" }}>
                    {typeLabel(activePost)} for {platform.label} · ≈{fmtTokens(totalTokens)} tokens utilized
                  </p>
                  {activePost.performanceLearnings?.summary && (
                    <div className="row" style={{ gap: 6, alignItems: "center", marginTop: 6, fontSize: 13, color: "var(--sa-emerald, #059669)", fontWeight: 500 }}>
                      <Icon name="check" size={14} />
                      <span>{activePost.performanceLearnings.summary}</span>
                    </div>
                  )}
                </div>

                <div className="row wrap" style={{ gap: 8 }}>
                  {(platform.key === "instagram" || platform.key === "facebook") && (
                    <Segmented
                      value={view}
                      onChange={(v) => {
                        setView(v);
                        if (placement !== "both") setPlacement(v === "story" ? "story" : "feed");
                      }}
                      options={[
                        { value: "feed", label: "Feed Preview" },
                        { value: "story", label: "Story Preview" },
                      ]}
                    />
                  )}
                  <Btn
                    icon="calendar"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setWhen({ mode: "later", ...defaultSchedule(activePost.scheduledAt) });
                      setScheduleModalOpen(true);
                    }}
                    disabled={activePost.status === "published"}
                  >
                    Schedule
                  </Btn>
                  <Btn
                    variant="grad"
                    icon="upload"
                    size="sm"
                    loading={busy === "publish"}
                    onClick={handlePublishNow}
                    disabled={activePost.status === "published"}
                  >
                    {activePost.status === "published" ? "Published" : `Publish to ${whereLabel}`}
                  </Btn>
                  <Btn icon="copy" variant="ghost" size="sm" onClick={() => { navigator.clipboard?.writeText([content.caption, (content.hashtags || []).join(" ")].filter(Boolean).join("\n\n")); toast("Caption copied to clipboard!", "success"); }}>
                    Copy
                  </Btn>
                  <Btn icon="refresh" variant="ghost" size="sm" onClick={restart}>
                    New Post
                  </Btn>
                </div>
              </div>

              {/* Split 2-Column Workspace Layout */}
              <div style={{ display: "grid", gridTemplateColumns: "minmax(380px, 420px) 1fr", gap: 32, alignItems: "start" }}>
                {/* Left: Smartphone Interactive Preview */}
                <div style={{ position: "sticky", top: 20 }}>
                  <PhonePreview
                    post={activePost}
                    content={content}
                    view={view}
                    media={media}
                    platform={platform.key}
                  />
                </div>

                {/* Right: Interactive Editor & Media Studio */}
                {platform.key === "youtube" ? (
                  <div style={{ display: "grid", gap: 20 }}>
                    {/* 1. Title Laboratory */}
                    <div style={{ display: "grid", gap: 8, background: "#fff", border: "1px solid var(--sa-border)", borderRadius: 16, padding: "18px 20px" }}>
                      <div className="row between">
                        <label className="strong" style={{ fontSize: 14.5 }}>
                          YouTube Video Title <span style={{ color: "#ef4444" }}>*</span>
                        </label>
                        <span className={cx("small", (content.title?.length || 0) > 100 ? "red" : "muted")}>
                          {content.title?.length || 0} / 100 chars (Optimal: 40–70)
                        </span>
                      </div>
                      <input
                        className="sa-input"
                        style={{ fontSize: 15, fontWeight: 600, padding: "10px 14px", height: 44, borderRadius: 10 }}
                        value={content.title || ""}
                        onChange={(e) => updateContent({ title: e.target.value })}
                        placeholder="Enter a clickable, search-friendly title..."
                      />

                      {/* Alternative CTR Angles */}
                      {content.titleAlternatives?.length > 0 && (
                        <div style={{ marginTop: 8 }}>
                          <span className="small muted" style={{ display: "block", marginBottom: 6, fontWeight: 500 }}>
                            ⚡ AI CTR-Optimized Title Angles (Click to apply):
                          </span>
                          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                            {content.titleAlternatives.map((alt, i) => (
                              <button
                                key={i}
                                type="button"
                                className="sa-chip"
                                style={{ textAlign: "left", justifyContent: "flex-start", padding: "8px 12px", height: "auto", fontSize: 13, background: "var(--sa-bg)", border: "1px solid var(--sa-border)", borderRadius: 8, cursor: "pointer" }}
                                onClick={() => updateContent({ title: alt })}
                              >
                                <span style={{ color: "#cc0000", fontWeight: 700, marginRight: 6 }}>#{i + 1}</span>
                                {alt}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* 2. Video Upload & AI Thumbnail Dock (Side-by-Side Cards) */}
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 14 }}>
                      {/* Video Upload Dock */}
                      <div style={{ background: "#fff", border: activePost.video?.url ? "1.5px solid #10b981" : "1.5px dashed var(--sa-border)", borderRadius: 16, padding: "16px 18px", overflow: "hidden" }}>
                        <div className="row between" style={{ marginBottom: 10 }}>
                          <span className="strong" style={{ fontSize: 14 }}>🎬 Video File (MP4/MOV)</span>
                          {activePost.video?.url ? (
                            <Pill tone="green">Attached</Pill>
                          ) : (
                            <Pill tone="amber">Required</Pill>
                          )}
                        </div>
                        {activePost.video?.url ? (
                          <div style={{ display: "grid", gap: 8 }}>
                            <div className="small muted" style={{ wordBreak: "break-all" }}>
                              <b>File:</b> {activePost.video.filename || "video.mp4"}
                              {activePost.video.size && ` · ${(activePost.video.size / (1024 * 1024)).toFixed(1)} MB`}
                            </div>
                            <Btn
                              size="sm"
                              variant="outline"
                              icon="upload"
                              loading={busy === "upload"}
                              onClick={() => fileInputRef.current?.click()}
                            >
                              Replace Video
                            </Btn>
                          </div>
                        ) : (
                          <div style={{ textAlign: "center", padding: "10px 0" }}>
                            <p className="small muted" style={{ margin: "0 0 10px" }}>
                              Upload your externally edited {activePost.contentType === "short" ? "vertical 9:16 Short" : "horizontal 16:9 video"}
                            </p>
                            <Btn
                              size="sm"
                              variant="primary"
                              icon="upload"
                              loading={busy === "upload"}
                              onClick={() => fileInputRef.current?.click()}
                            >
                              Upload Edited Video
                            </Btn>
                          </div>
                        )}
                      </div>

                      {/* AI Thumbnail Studio Dock */}
                      <div style={{ background: "#fff", border: activePost.thumbnail?.url ? "1.5px solid #6366f1" : "1.5px dashed var(--sa-border)", borderRadius: 16, padding: "16px 18px", overflow: "hidden" }}>
                        <div className="row between" style={{ marginBottom: 10 }}>
                          <span className="strong" style={{ fontSize: 14 }}>🖼️ Custom Thumbnail</span>
                          {activePost.thumbnail?.url ? (
                            <Pill tone="violet">Ready</Pill>
                          ) : (
                            <Pill tone="blue">AI Concept</Pill>
                          )}
                        </div>
                        {activePost.thumbnail?.url ? (
                          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                            <img
                              src={activePost.thumbnail.url}
                              alt="Thumbnail"
                              style={{
                                width: 66,
                                height: activePost.contentType === "short" ? 52 : 42,
                                objectFit: "cover",
                                borderRadius: 8,
                                border: "1px solid var(--sa-border)",
                                flexShrink: 0,
                              }}
                            />
                            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", flex: "1 1 140px" }}>
                              <Btn size="sm" variant="outline" icon="sparkles" onClick={() => setGenOpen(true)}>
                                Change AI
                              </Btn>
                              <Btn size="sm" variant="ghost" icon="upload" loading={busy === "upload"} onClick={() => fileInputRef.current?.click()}>
                                Upload
                              </Btn>
                            </div>
                          </div>
                        ) : (
                          <div>
                            {content.visual?.onImageText && (
                              <div className="small muted" style={{ marginBottom: 8 }}>
                                <b>Suggested Text:</b> "{content.visual.onImageText}"
                              </div>
                            )}
                            <div className="row wrap" style={{ gap: 8 }}>
                              <Btn size="sm" variant="grad" icon="sparkles" onClick={() => setGenOpen(true)}>
                                Generate AI Art
                              </Btn>
                              <Btn size="sm" variant="outline" icon="upload" loading={busy === "upload"} onClick={() => fileInputRef.current?.click()}>
                                Upload Image
                              </Btn>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* 3. Opening Hooks & Script Blueprint */}
                    {content.hooks?.length > 0 && (
                      <div style={{ background: "var(--sa-primary-50)", border: "1px solid #c7bbf9", borderRadius: 16, padding: 16 }}>
                        <div className="row between" style={{ marginBottom: 8 }}>
                          <div className="row" style={{ gap: 6, alignItems: "center" }}>
                            <Icon name="sparkles" size={16} style={{ color: "var(--sa-primary)" }} />
                            <b style={{ fontSize: 13.5 }}>First 3-Second Viral Opening Hooks (For Recording)</b>
                          </div>
                          <Btn
                            size="sm"
                            variant="ghost"
                            icon="copy"
                            onClick={() => {
                              navigator.clipboard?.writeText(content.hooks.join("\n\n"));
                              toast("Hooks copied to clipboard!", "success");
                            }}
                          >
                            Copy Hooks
                          </Btn>
                        </div>
                        <div style={{ display: "grid", gap: 6 }}>
                          {content.hooks.map((h, i) => (
                            <div key={i} className="small" style={{ background: "#fff", padding: "8px 12px", borderRadius: 8, border: "1px solid var(--sa-border)" }}>
                              <b style={{ color: "var(--sa-primary)", marginRight: 6 }}>Angle {i + 1}:</b> {h}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* 4. SEO Description & Chapters */}
                    <div style={{ display: "grid", gap: 10 }}>
                      <div className="row between">
                        <label className="strong" style={{ fontSize: 14 }}>SEO Description & Chapters</label>
                        <span className="small muted">{content.description?.length || 0} / 5000</span>
                      </div>
                      <textarea
                        className="big"
                        style={{ minHeight: 140, fontSize: 13.5 }}
                        value={content.description || ""}
                        onChange={(e) => updateContent({ description: e.target.value })}
                        placeholder="YouTube SEO description with intro, timestamps, and links..."
                      />

                      {/* Chapters Preview */}
                      {content.chapters?.length > 0 && (
                        <div className="small muted" style={{ background: "#f8f8fb", padding: "10px 14px", borderRadius: 10, border: "1px solid var(--sa-border)" }}>
                          <b>Detected Video Chapters:</b>
                          <div className="row wrap" style={{ gap: 10, marginTop: 4 }}>
                            {content.chapters.map((ch, idx) => (
                              <span key={idx} style={{ background: "#fff", padding: "3px 8px", borderRadius: 6, border: "1px solid var(--sa-border)" }}>
                                <code>{ch.time}</code> {ch.title}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* 5. Video Tags & Visibility */}
                    <div className="row wrap between" style={{ gap: 14, alignItems: "flex-end" }}>
                      <div className="grow" style={{ display: "grid", gap: 6 }}>
                        <label className="strong" style={{ fontSize: 13.5 }}>Search Tags (Keywords)</label>
                        <div className="sa-tagrow wrap" style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                          {(content.tags || []).map((t, idx) => (
                            <span
                              key={idx}
                              className="sa-igtag on"
                              style={{ cursor: "pointer", background: "#f1f5f9", borderColor: "#cbd5e1", color: "#334155" }}
                              onClick={() => updateContent({ tags: (content.tags || []).filter((_, i) => i !== idx) })}
                            >
                              {t} ×
                            </span>
                          ))}
                        </div>
                      </div>

                      <div style={{ display: "grid", gap: 6, minWidth: 160 }}>
                        <label className="strong" style={{ fontSize: 13.5 }}>Visibility</label>
                        <select
                          className="sa-input"
                          style={{ height: 36, fontSize: 13 }}
                          value={content.privacyStatus || "public"}
                          onChange={(e) => updateContent({ privacyStatus: e.target.value })}
                        >
                          <option value="public">🌐 Public (Everyone)</option>
                          <option value="unlisted">🔗 Unlisted (Link only)</option>
                          <option value="private">🔒 Private (Only you)</option>
                        </select>
                      </div>
                    </div>

                    {/* Mention Channels / Accounts (Before Approve) */}
                    <MentionAccountsBox
                      platform={platform.key}
                      productId={pid}
                      productProfile={current?.aiProfile}
                      content={content}
                      brief={flow.brief}
                      userPrompt={flow.prompt}
                      disabled={activePost.status === "published"}
                      onChangeMentions={(mentions) => updateContent({ mentions })}
                    />

                    {/* Action Bar: Save, Approve, Publish, Schedule */}
                    <div className="sa-step-foot" style={{ marginTop: 8 }}>
                      <Btn
                        onClick={() => savePostChanges(true)}
                        loading={busy === "save"}
                      >
                        Save Draft
                      </Btn>

                      <div className="row wrap" style={{ gap: 10 }}>
                        <Btn
                          icon="check"
                          variant="primary"
                          onClick={handleApprove}
                          loading={busy === "approve"}
                          disabled={activePost.status === "approved" || activePost.status === "published"}
                        >
                          {activePost.status === "approved" ? "Approved ✓" : "Approve Video"}
                        </Btn>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div style={{ display: "grid", gap: 20 }}>
                    {/* Hook & Caption Edit */}
                    <div style={{ display: "grid", gap: 10 }}>
                      <div className="row between">
                        <label className="strong" style={{ fontSize: 14 }}>Post Caption & Hook</label>
                        <span className="small muted">{content.caption?.length || 0} / {pm.captionLimit || 2200}</span>
                      </div>

                      <textarea
                        className="big"
                        style={{ minHeight: 180, fontSize: 14.5 }}
                        value={content.caption || ""}
                        onChange={(e) => updateContent({ caption: e.target.value })}
                        placeholder="Post caption..."
                      />

                      {/* AI Revision Quick Chips */}
                      <div className="row wrap" style={{ gap: 6 }}>
                        <span className="small muted" style={{ marginRight: 4 }}>AI Polish:</span>
                        {QUICK_REVISE.map((qr) => (
                          <button
                            key={qr.label}
                            type="button"
                            className="sa-chip"
                            disabled={!!busy}
                            style={{ height: 28, fontSize: 12, cursor: "pointer" }}
                            onClick={() => handleRevise(qr.prompt)}
                          >
                            <Icon name="sparkles" size={12} style={{ marginRight: 4 }} />
                            {qr.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Real Hashtags Section */}
                    <div style={{ display: "grid", gap: 8 }}>
                      <div className="row between">
                        <label className="strong" style={{ fontSize: 14 }}>
                          Real Hashtags ({(content.hashtags || []).length} / {pm.maxTags || 6})
                        </label>
                        <span className="small muted">Click to toggle</span>
                      </div>

                      {/* Active Hashtags Cloud */}
                      <div className="sa-tagrow wrap" style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                        {(content.hashtags || []).map((t) => (
                          <button
                            key={t}
                            type="button"
                            className="sa-igtag on"
                            style={{ cursor: "pointer" }}
                            onClick={() => toggleHashtag(t)}
                            title="Click to remove"
                          >
                            {t} ×
                          </button>
                        ))}
                        {(!content.hashtags || content.hashtags.length === 0) && (
                          <span className="small muted">No hashtags selected. Click from researched hashtags below:</span>
                        )}
                      </div>

                      {/* Researched Hashtags Pool */}
                      {realHashtagPool.length > 0 && (
                        <div style={{ marginTop: 4 }}>
                          <span className="small muted" style={{ display: "block", marginBottom: 6 }}>
                            Discovered by {platform.label} researcher:
                          </span>
                          <div className="sa-tagrow wrap" style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                            {realHashtagPool.map((tag) => {
                              const cleanTag = tag.startsWith("#") ? tag : `#${tag}`;
                              const isChosen = (content.hashtags || []).includes(cleanTag);
                              return (
                                <button
                                  key={tag}
                                  type="button"
                                  className={cx("sa-igtag", isChosen && "on")}
                                  style={{ cursor: "pointer", opacity: isChosen ? 0.6 : 1 }}
                                  onClick={() => toggleHashtag(cleanTag)}
                                >
                                  {cleanTag} {isChosen ? "✓" : "+"}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* Add Custom Hashtag input */}
                      <form onSubmit={addCustomHashtag} className="row" style={{ gap: 8, marginTop: 4 }}>
                        <input
                          className="sa-input"
                          style={{ height: 34, fontSize: 13, maxWidth: 220 }}
                          placeholder="Add custom hashtag..."
                          value={customTagInput}
                          onChange={(e) => setCustomTagInput(e.target.value)}
                        />
                        <Btn size="sm" type="submit">Add Tag</Btn>
                      </form>
                    </div>

                    {/* Media Section: Hidden if user already attached AI image in Step 1 */}
                    {!(flow.preparedMedia?.length > 0 || (flow.mediaMode === "ai" && media.length > 0)) && (
                      <div style={{ display: "grid", gap: 10, padding: 16, background: "var(--sa-bg)", borderRadius: 16 }}>
                        <div className="row between">
                          <label className="strong" style={{ fontSize: 14 }}>Post Media & Visuals</label>
                          <span className="small muted">
                            {media.length} media item{media.length === 1 ? "" : "s"}
                          </span>
                        </div>

                        {/* Attached media list */}
                        {media.length > 0 && (
                          <div className="row wrap" style={{ gap: 10 }}>
                            {media.map((m, idx) => (
                              <div key={m.url || idx} style={{ position: "relative", width: 72, height: 72, borderRadius: 12, overflow: "hidden", border: "1px solid var(--sa-border)" }}>
                                {m.type === "video" ? (
                                  <video src={m.url} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                                ) : (
                                  <img src={m.url} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleRemoveMedia(idx)}
                                  style={{
                                    position: "absolute",
                                    top: 4,
                                    right: 4,
                                    background: "rgba(0,0,0,0.65)",
                                    color: "#fff",
                                    border: 0,
                                    borderRadius: "50%",
                                    width: 20,
                                    height: 20,
                                    cursor: "pointer",
                                    display: "grid",
                                    placeItems: "center",
                                    fontSize: 12,
                                  }}
                                >
                                  ×
                                </button>
                              </div>
                            ))}
                          </div>
                        )}

                        {/* AI Visual Brief Idea */}
                        {content.visual?.brief && (
                          <div className="small muted" style={{ lineHeight: 1.5, background: "#fff", padding: "10px 12px", borderRadius: 10, border: "1px solid var(--sa-border)" }}>
                            <b style={{ color: "var(--sa-ink)" }}>AI Visual Concept:</b> {content.visual.brief}
                            {content.visual.onImageText && (
                              <div style={{ marginTop: 4 }}>
                                <b>Text on Image:</b> "{content.visual.onImageText}"
                              </div>
                            )}
                          </div>
                        )}

                        {/* Media Action Buttons */}
                        <div className="row wrap" style={{ gap: 10 }}>
                          <Btn
                            icon="upload"
                            size="sm"
                            loading={busy === "upload"}
                            onClick={() => fileInputRef.current?.click()}
                          >
                            Add Image from Machine
                          </Btn>
                          <Btn
                            icon="sparkles"
                            variant="primary"
                            size="sm"
                            onClick={() => setGenOpen(true)}
                          >
                            AI Generated Image
                          </Btn>
                        </div>
                      </div>
                    )}

                    {/* AI Content Intelligence Evaluation Panel (Non-destructive Review) */}
                    <DraftIntelligencePanel
                      productId={pid}
                      platform={platform.key}
                      draft={content}
                      referencePost={flow.referencePost}
                      disabled={activePost.status === "published"}
                      onApplyHook={(hookText) => {
                        if (platform.key === "youtube") {
                          updateContent({ title: hookText, hooks: [hookText, ...(content.hooks || []).slice(1)] });
                          return;
                        }
                        const lines = String(content.caption || "").split("\n");
                        const firstNonEmpty = lines.findIndex((l) => l.trim().length > 0);
                        const rest = firstNonEmpty >= 0 ? lines.slice(firstNonEmpty + 1).join("\n").trim() : "";
                        updateContent({
                          caption: rest ? `${hookText}\n\n${rest}` : hookText,
                          hooks: [hookText, ...(content.hooks || []).slice(1)],
                        });
                      }}
                      onApplyCaption={(nextCaption) =>
                        updateContent(platform.key === "youtube" ? { description: nextCaption } : { caption: nextCaption })
                      }
                      onApplyCta={(ctaText) => {
                        if (platform.key === "youtube") {
                          const cur = String(content.description || "").trim();
                          const next = cur.includes(ctaText) ? cur : `${cur}\n\n${ctaText}`.trim();
                          updateContent({ description: next });
                          return;
                        }
                        const cur = String(content.caption || "").trim();
                        const next = cur.includes(ctaText) ? cur : `${cur}\n\n${ctaText}`.trim();
                        updateContent({ caption: next, callToAction: ctaText });
                      }}
                      onApplyHashtags={(tags) => {
                        if (platform.key === "youtube") {
                          const cleanTags = Array.from(new Set((tags || []).map((t) => String(t).replace(/^#/, "")))).slice(0, 10);
                          updateContent({ tags: cleanTags });
                          return;
                        }
                        const clean = Array.from(
                          new Set((tags || []).map((t) => (String(t).startsWith("#") ? String(t) : `#${t}`)))
                        ).slice(0, pm.maxTags || 8);
                        updateContent({ hashtags: clean });
                      }}
                    />

                    {/* Mention Accounts / Pages (Before Approve & Publish) */}
                    <MentionAccountsBox
                      platform={platform.key}
                      productId={pid}
                      productProfile={current?.aiProfile}
                      content={content}
                      brief={flow.brief}
                      userPrompt={flow.prompt}
                      disabled={activePost.status === "published"}
                      onChangeMentions={(mentions) => updateContent({ mentions })}
                    />

                    {/* Placement Choice: Feed | Story | Both */}
                    <div
                      style={{
                        display: "grid",
                        gap: 10,
                        padding: 16,
                        background: "var(--sa-bg)",
                        borderRadius: 16,
                        border: "1px solid var(--sa-border)",
                      }}
                    >
                      <div className="row between wrap" style={{ gap: 8 }}>
                        <div>
                          <label className="strong" style={{ fontSize: 14 }}>Publish Destination</label>
                          <span className="small muted" style={{ display: "block" }}>
                            Choose where to publish or schedule on {platform.label}
                          </span>
                        </div>
                        <Pill tone={placement === "both" ? "violet" : placement === "story" ? "amber" : "green"}>
                          {whereLabel}
                        </Pill>
                      </div>
                      <div className="sa-grid g-3" style={{ gap: 8 }}>
                        {[
                          { key: "feed", label: "Feed Only", desc: "Publish only to the feed", icon: "grid" },
                          { key: "story", label: "Story Only", desc: "Publish only to the story (24h)", icon: "clock" },
                          { key: "both", label: "Both (Feed + Story)", desc: "Publish to both feed and story", icon: "layers" },
                        ].map((opt) => {
                          const active = placement === opt.key;
                          return (
                            <button
                              key={opt.key}
                              type="button"
                              disabled={activePost.status === "published"}
                              onClick={() => choosePlacement(opt.key)}
                              style={{
                                textAlign: "left",
                                padding: "10px 12px",
                                borderRadius: 12,
                                border: active ? "1.5px solid var(--sa-primary)" : "1px solid var(--sa-border)",
                                background: active ? "rgba(91, 76, 246, 0.06)" : "#fff",
                                cursor: activePost.status === "published" ? "default" : "pointer",
                                display: "grid",
                                gap: 3,
                              }}
                            >
                              <div className="row" style={{ gap: 6, alignItems: "center" }}>
                                <Icon name={opt.icon} size={14} style={{ color: active ? "var(--sa-primary)" : "var(--sa-muted)" }} />
                                <b style={{ fontSize: 13, color: active ? "var(--sa-primary)" : "var(--sa-ink)" }}>{opt.label}</b>
                              </div>
                              <span className="small muted" style={{ fontSize: 11.5 }}>{opt.desc}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Action Bar: Save, Approve, Publish, Schedule */}
                    <div className="sa-step-foot" style={{ marginTop: 8 }}>
                      <Btn
                        onClick={() => savePostChanges(true)}
                        loading={busy === "save"}
                      >
                        Save Draft
                      </Btn>

                      <div className="row wrap" style={{ gap: 10 }}>
                        <Btn
                          icon="check"
                          onClick={handleApprove}
                          loading={busy === "approve"}
                          disabled={activePost.status === "approved" || activePost.status === "published"}
                        >
                          {activePost.status === "approved" || activePost.status === "scheduled" ? "Approved" : "Approve"}
                        </Btn>

                        <Btn
                          icon="calendar"
                          onClick={() => {
                            setWhen({ mode: "later", ...defaultSchedule(activePost.scheduledAt) });
                            setScheduleModalOpen(true);
                          }}
                          disabled={activePost.status === "published"}
                        >
                          Schedule for Later
                        </Btn>

                        <Btn
                          variant="grad"
                          icon="upload"
                          loading={busy === "publish"}
                          onClick={handlePublishNow}
                          disabled={activePost.status === "published"}
                        >
                          {activePost.status === "published" ? "Published" : `Publish to ${whereLabel}`}
                        </Btn>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </section>
          )}

          {/* ═════════════════════════════════════════════════════════════
          AI IMAGE GENERATOR MODAL
          ═════════════════════════════════════════════════════════════ */}
          {genOpen && (
            <ImageGenerator
              open={genOpen}
              onClose={() => setGenOpen(false)}
              post={activePost || { contentType: flow.format, content: { visual: { brief: flow.prompt } } }}
              platform={platform.key}
              productId={pid}
              productName={current?.aiProfile?.name || ""}
              contentType={activePost?.contentType || flow.format || "image"}
              onUse={(picked) => {
                handleAiImagesPicked(picked);
                setGenOpen(false);
              }}
            />
          )}

          {/* ═════════════════════════════════════════════════════════════
          SCHEDULE DATE & TIME MODAL
          ═════════════════════════════════════════════════════════════ */}
          {scheduleModalOpen && (
            <Modal
              title="Schedule Post"
              open={scheduleModalOpen}
              onClose={() => setScheduleModalOpen(false)}
            >
              <div style={{ display: "grid", gap: 18 }}>
                <p className="lead" style={{ margin: 0 }}>
                  Pick a date and time. Sociva will automatically publish this {typeLabel(activePost).toLowerCase()} to your {pm.where[placement]}.
                </p>

                <ScheduleFields
                  value={when}
                  onChange={setWhen}
                  disabled={busy === "schedule"}
                />

                <div className="row end" style={{ gap: 10, marginTop: 12 }}>
                  <Btn variant="ghost" onClick={() => setScheduleModalOpen(false)}>Cancel</Btn>
                  <Btn variant="primary" icon="calendar" loading={busy === "schedule"} onClick={handleScheduleSubmit}>
                    Confirm Schedule
                  </Btn>
                </div>
              </div>
            </Modal>
          )}

          {/* ═════════════════════════════════════════════════════════════
          PROMPT REQUIRED POPUP MODAL
          ═════════════════════════════════════════════════════════════ */}
          {promptModalOpen && (
            <Modal
              title="Post Prompt Required"
              open={promptModalOpen}
              onClose={() => setPromptModalOpen(false)}
              width={540}
            >
              <form onSubmit={handleModalSubmit} style={{ display: "grid", gap: 18 }}>
                <div style={{ display: "flex", gap: 14, alignItems: "flex-start", background: "rgba(239, 68, 68, 0.06)", border: "1px solid rgba(239, 68, 68, 0.2)", borderRadius: 14, padding: "14px 16px" }}>
                  <div style={{ width: 36, height: 36, borderRadius: "50%", background: "#fee2e2", display: "grid", placeItems: "center", flexShrink: 0, color: "#ef4444" }}>
                    <Icon name="alert" size={20} />
                  </div>
                  <div>
                    <span className="strong" style={{ fontSize: 14.5, color: "#b91c1c" }}>
                      Prompt Field is Required
                    </span>
                    <p className="small muted" style={{ margin: "4px 0 0", color: "#475569", lineHeight: 1.45 }}>
                      Please enter what you want your post to be about. The AI agent needs a prompt to research relevant hashtags, craft high-converting copy, and design your post visual.
                    </p>
                  </div>
                </div>

                <div style={{ display: "grid", gap: 8 }}>
                  <div className="row between">
                    <label className="strong" style={{ fontSize: 13.5 }}>
                      Describe your post concept or product <span className="red">*</span>
                    </label>
                    <span className={cx("small", popupPrompt.trim().length >= 10 ? "muted" : "red")}>
                      {popupPrompt.trim().length}/10 min characters
                    </span>
                  </div>
                  <textarea
                    className="big"
                    autoFocus
                    rows={4}
                    value={popupPrompt}
                    onChange={(e) => {
                      setPopupPrompt(e.target.value);
                      setFlow({ prompt: e.target.value });
                    }}
                    style={{
                      minHeight: 110,
                      fontSize: 14,
                      borderColor: popupPrompt.trim().length > 0 && popupPrompt.trim().length < 10 ? "#ef4444" : undefined,
                    }}
                    placeholder="e.g. Announce our weekend flash sale: 20% off all organic skincare products with code GLOW20. Highlight natural ingredients and fast shipping."
                  />
                </div>

                {/* Quick Starter Inspiration */}
                <div>
                  <span className="small muted" style={{ display: "block", marginBottom: 8, fontWeight: 500 }}>
                    💡 Or click a quick starter concept for {brandName}:
                  </span>
                  <div className="row wrap" style={{ gap: 6 }}>
                    {[
                      { label: "🔥 Flash Sale", text: `Special limited-time flash sale for ${brandName}: get 20% off all orders this weekend with code FLASH20. Emphasize urgency and our bestsellers!` },
                      { label: "✨ New Arrival", text: `Introducing our latest product at ${brandName}! Highlight premium craftsmanship, unique benefits, and why our community loves it.` },
                      { label: "💡 Tips & Advice", text: `Top 3 essential tips for getting the best results with ${brandName}. Provide real value and invite followers to share their experience in comments.` },
                      { label: "⭐ Customer Spotlight", text: `Sharing a wonderful 5-star review from our happy customer for ${brandName}. Show appreciation and encourage new customers to try it today.` },
                    ].map((idea) => (
                      <button
                        key={idea.label}
                        type="button"
                        onClick={() => {
                          setPopupPrompt(idea.text);
                          setFlow({ prompt: idea.text });
                        }}
                        style={{
                          border: "1px solid var(--sa-border)",
                          background: "var(--sa-bg)",
                          borderRadius: 20,
                          padding: "5px 12px",
                          fontSize: 12,
                          cursor: "pointer",
                          transition: "all 0.15s ease",
                          fontWeight: 500,
                        }}
                      >
                        {idea.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="row end" style={{ gap: 10, marginTop: 8 }}>
                  <Btn variant="ghost" onClick={() => setPromptModalOpen(false)}>
                    Cancel
                  </Btn>
                  <Btn
                    type="submit"
                    variant="grad"
                    icon="sparkles"
                    disabled={popupPrompt.trim().length < 10}
                  >
                    Generate Post with AI
                  </Btn>
                </div>
              </form>
            </Modal>
          )}

        </>
      )}

      {/* ───── Hidden file input (always mounted so fileInputRef works on all steps) ───── */}
      <input
        ref={fileInputRef}
        type="file"
        hidden
        accept="image/jpeg,image/png,video/mp4,video/quicktime"
        onChange={handleFileUpload}
      />

      {/* ───── Modals ───── */}
      <CreateProjectModal
        open={projectModalOpen}
        onClose={() => setProjectModalOpen(false)}
      />

      <BrandKnowledgeModal
        open={knowledgeModalOpen}
        onClose={() => setKnowledgeModalOpen(false)}
        productId={pid}
        productName={brandName}
        onUpdated={refreshProducts}
      />

      <Modal
        open={refPickerOpen}
        onClose={() => setRefPickerOpen(false)}
        title={`Previous Published Posts — ${brandName}`}
        sub={`Select a published post from ${brandName} on this topic to carry its wins, mistakes & metrics into your new post.`}
      >
        <div style={{ display: "grid", gap: 12, maxHeight: "62vh", overflowY: "auto" }}>
          {refLoading ? (
            <div className="row center" style={{ padding: 28, gap: 10 }}>
              <Spinner />
              <span className="muted small">Loading published posts for {brandName}...</span>
            </div>
          ) : refPosts.length === 0 ? (
            <div style={{ padding: 24, textAlign: "center", border: "1px dashed var(--sa-border)", borderRadius: 12 }}>
              <p className="strong" style={{ margin: "0 0 6px" }}>No published posts found for {brandName}</p>
              <small className="muted">
                Publish a post for this project first, or run Sync &amp; Analyze History inside AI Post Analyst.
              </small>
            </div>
          ) : (
            refPosts.map((rp) => {
              const isChosen =
                flow.referencePost &&
                String(flow.referencePost.sourcePostId || flow.referencePost.externalMediaId) ===
                  String(rp.sourcePostId || rp.externalMediaId);
              const q = rp.analysis?.overallQualityScore;
              return (
                <button
                  key={String(rp.sourcePostId || rp.externalMediaId)}
                  type="button"
                  onClick={() => {
                    setFlow({ referencePost: rp });
                    setRefPickerOpen(false);
                    toast("Previous post attached! AI will improve upon it during generation & review.", "success");
                  }}
                  style={{
                    width: "100%",
                    textAlign: "left",
                    padding: "12px 14px",
                    borderRadius: 12,
                    border: isChosen ? "1.5px solid var(--sa-primary)" : "1px solid var(--sa-border)",
                    background: isChosen ? "rgba(99,102,241,0.06)" : "#fff",
                    cursor: "pointer",
                    display: "grid",
                    gap: 6,
                  }}
                >
                  <div className="row between wrap" style={{ gap: 8, alignItems: "center" }}>
                    <div className="row" style={{ gap: 8, alignItems: "center" }}>
                      <PlatformIcon platform={rp.platform || "instagram"} size={15} />
                      <b style={{ fontSize: 13.5 }}>
                        {(rp.hook || (rp.caption || "").split("\n")[0] || "Untitled Post").slice(0, 75)}
                      </b>
                    </div>
                    <div className="row wrap" style={{ gap: 6 }}>
                      {q != null && <Pill tone={q >= 75 ? "green" : q >= 55 ? "amber" : "blue"}>Quality {q}/100</Pill>}
                      <Pill tone="gray">❤️ {rp.metrics?.likes ?? 0}</Pill>
                      <Pill tone="gray">💬 {rp.metrics?.comments ?? 0}</Pill>
                      {rp.metrics?.reach != null && <Pill tone="gray">👁️ {rp.metrics.reach}</Pill>}
                    </div>
                  </div>
                  {rp.caption && (
                    <small className="muted" style={{ fontSize: 12, lineHeight: 1.4 }}>
                      {rp.caption.slice(0, 140)}{rp.caption.length > 140 ? "..." : ""}
                    </small>
                  )}
                  {(rp.analysis?.mistakes?.length > 0 || rp.analysis?.improvements?.length > 0) && (
                    <div className="row wrap" style={{ gap: 6, marginTop: 2 }}>
                      {(rp.analysis.improvements || rp.analysis.mistakes).slice(0, 2).map((item, idx) => (
                        <span
                          key={idx}
                          style={{
                            fontSize: 11,
                            background: "#fffbeb",
                            color: "#b45309",
                            border: "1px solid #fde68a",
                            borderRadius: 6,
                            padding: "2px 7px",
                          }}
                        >
                          Tip: {item}
                        </span>
                      ))}
                    </div>
                  )}
                </button>
              );
            })
          )}
        </div>
      </Modal>
    </div>
  );
}
