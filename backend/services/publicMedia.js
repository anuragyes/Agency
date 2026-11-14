// ─────────────────────────────────────────────────────────────
// publicMedia.js — make a post's media downloadable for Instagram / Facebook right before approve / publish
//   Cloudinary set up  -> files still on this server (http://localhost:5000/uploads/...) are uploaded to Cloudinary
//                         and the post's URLs are swapped to the permanent https links (old drafts get fixed too).
//   Not set up         -> nothing changes here (PUBLIC_BASE_URL / ngrok still works as before).
// ─────────────────────────────────────────────────────────────
const { isConfigured, isLocalUrl, moveLocalMediaToCloud, uploadBuffer } = require("./cloudStorage.js");
const { localFileFor } = require("./imageGen/imageStorage.js");

const isVideoUrl = (url) => /\.(mp4|mov|webm|m4v|quicktime)(\?.*)?$/i.test(String(url || ""));
const isImageUrl = (url) => /\.(jpe?g|png|webp|gif|svg|avif|bmp)(\?.*)?$/i.test(String(url || ""));

/** @returns {Promise<{ moved: number, missing: string[] }>} */
const prepareMediaForPublish = async (doc) => {
    let mediaModified = false;
    const media = (doc.media || []).map((m) => (m.toObject ? m.toObject() : { ...m }));

    // 1. Heal any mislabeled media types based on file extension
    for (const m of media) {
        if (m.type === "video" && isImageUrl(m.url)) {
            m.type = "image";
            mediaModified = true;
        } else if (m.type === "image" && isVideoUrl(m.url)) {
            m.type = "video";
            mediaModified = true;
        }
    }

    let r = { moved: 0, missing: [] };
    if (isConfigured()) {
        r = await moveLocalMediaToCloud(media, localFileFor);
        if (r.moved) mediaModified = true;

        // reel cover image (Instagram)
        if (doc.coverUrl && isLocalUrl(doc.coverUrl)) {
            const file = localFileFor(doc.coverUrl);
            if (file) {
                const up = await uploadBuffer(await require("fs").promises.readFile(file), { folder: "posts", mimeType: "image/jpeg", filename: "cover.jpg" });
                doc.coverUrl = up.url;
                r.moved++;
            }
        }
    }

    if (mediaModified) {
        doc.media = media;
        doc.markModified?.("media");
    }

    // 2. Auto-recover mismatched contentType:
    // If a post is labeled 'reel' (e.g. from weekly planner 9:16 template),
    // but only contains images and zero videos, adapt contentType to 'image' (or 'carousel')
    // so Instagram / Facebook API doesn't block or reject the publish.
    const hasRealVideo = (doc.media || []).some((m) => m.type === "video" || isVideoUrl(m.url));
    const imageCount = (doc.media || []).filter((m) => m.type === "image" || isImageUrl(m.url)).length;

    if (doc.contentType === "reel" && !hasRealVideo && imageCount > 0) {
        doc.contentType = imageCount > 1 ? "carousel" : "image";
        doc.markModified?.("contentType");
    }

    return r;
};

module.exports = { prepareMediaForPublish };
