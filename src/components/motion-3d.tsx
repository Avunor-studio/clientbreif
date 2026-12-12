"use client";

import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  motion,
  useInView,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
} from "motion/react";
import {
  AudioLines,
  Check,
  FileDiff,
  FileText,
  LayoutTemplate,
  ShieldCheck,
} from "lucide-react";

function useClientReducedMotion(): boolean {
  const raw = useReducedMotion();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return Boolean(mounted && raw);
}

export function HeroSection3D({ children }: { children: ReactNode }) {
  const sectionRef = useRef<HTMLElement>(null);
  const rectRef = useRef<DOMRect | null>(null);
  const inView = useInView(sectionRef, { amount: 0.05 });
  const reduced = useClientReducedMotion();

  const rawX = useMotionValue(0);
  const smoothX = useSpring(rawX, { stiffness: 120, damping: 24 });

  const gridShiftX = useTransform(smoothX, [-0.5, 0.5], [8, -8]);

  function handleMouseEnter() {
    if (reduced || !sectionRef.current) return;
    rectRef.current = sectionRef.current.getBoundingClientRect();
  }

  function handleMouseMove(e: React.MouseEvent<HTMLElement>) {
    if (reduced || !sectionRef.current) return;
    const rect = rectRef.current ?? sectionRef.current.getBoundingClientRect();
    rectRef.current = rect;
    if (rect.width > 0) {
      rawX.set((e.clientX - rect.left) / rect.width - 0.5);
    }
  }

  function handleMouseLeave() {
    rectRef.current = null;
    rawX.set(0);
  }

  return (
    <section
      ref={sectionRef}
      className="hero-shell"
      onMouseEnter={handleMouseEnter}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
    >
      <div className="hero-3d-backdrop" aria-hidden="true">
        <div className="hero-horizon-mask">
          <motion.div
            className="hero-horizon-plane"
            style={
              reduced
                ? undefined
                : {
                    x: gridShiftX,
                  }
            }
          >
            <div className="hero-horizon-grid" />
            {!reduced && inView && (
              <motion.div
                className="hero-horizon-sweep"
                animate={{ y: ["-25%", "115%"] }}
                transition={{
                  duration: 7.5,
                  repeat: Infinity,
                  ease: "easeInOut",
                }}
              />
            )}
          </motion.div>
        </div>

        <div className="hero-reg-marks site-width">
          <span className="hero-reg-mark">+</span>
          <span className="hero-reg-mark">+</span>
        </div>
      </div>

      <div className="home-hero site-width">{children}</div>
    </section>
  );
}

const waveHeights = [0.45, 0.95, 0.65, 1, 0.5];

export function Hero3DStage({ children }: { children: ReactNode }) {
  const stageRef = useRef<HTMLDivElement>(null);
  const inView = useInView(stageRef, { amount: 0.05 });
  const reduced = useClientReducedMotion();

  return (
    <div ref={stageRef} className="hero-preview-stage">
      <motion.figure
        className="workspace-preview hero-preview-frame"
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={reduced ? { duration: 0 } : { duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
      >
        <figcaption className="hero-preview-chrome">
          <span className="hero-chrome-title">
            <span className="hero-chrome-dots" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            <LayoutTemplate size={14} aria-hidden="true" /> ClientBrief workspace
          </span>
          <span className="hero-chrome-meta">Sample discovery meeting</span>
        </figcaption>

        <div className="hero-preview-media">{children}</div>

        <div className="hero-preview-strip" aria-label="Workspace highlights">
          <motion.div
            className="hero-preview-item"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={reduced ? { duration: 0 } : { duration: 0.4, delay: 0.12, ease: "easeOut" }}
          >
            <div className="hero-preview-item-head">
              <AudioLines size={13} aria-hidden="true" />
              <span>01:14 · Client speaker</span>
              <span className="hero-wave-bars" aria-hidden="true">
                {waveHeights.map((h, idx) => (
                  <motion.span
                    key={idx}
                    animate={
                      reduced || !inView
                        ? undefined
                        : { scaleY: [h, 0.35 + ((idx * 0.25) % 0.65), h] }
                    }
                    transition={
                      reduced || !inView
                        ? undefined
                        : {
                            duration: 1.1 + idx * 0.16,
                            repeat: Infinity,
                            ease: "easeInOut",
                          }
                    }
                  />
                ))}
              </span>
            </div>
            <p>“Keep five pages and simplify the enquiry form.”</p>
          </motion.div>

          <motion.div
            className="hero-preview-item"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={reduced ? { duration: 0 } : { duration: 0.4, delay: 0.2, ease: "easeOut" }}
          >
            <div className="hero-preview-item-head">
              <FileDiff size={13} aria-hidden="true" />
              <span>Version diff · v1 → v2</span>
            </div>
            <p>100% cited · +3 scope items, 0 invented dates</p>
          </motion.div>

          <motion.div
            className="hero-preview-item"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={reduced ? { duration: 0 } : { duration: 0.4, delay: 0.28, ease: "easeOut" }}
          >
            <div className="hero-preview-item-head">
              <Check size={13} aria-hidden="true" />
              <span>Brief v2 · Client approved</span>
            </div>
            <p>Branded PDF &amp; 7-day revocable link ready</p>
          </motion.div>
        </div>
      </motion.figure>
    </div>
  );
}

const stackLayers = [
  {
    step: "01",
    label: "Raw Recording",
    title: "Multi-language or English call audio",
    detail: "250 MB / 60 min private storage · Speaker diarization & timestamps",
    quote: "“Let’s build a five-page site, and Alex will send the logo.”",
    theme: "dark" as const,
    icon: AudioLines,
  },
  {
    step: "02",
    label: "Verified Transcript",
    title: "Timestamped, speaker-corrected record",
    detail: "Jump audio directly to any cited line before generating outputs",
    quote: "01:14 · Client Lead — Edited & saved at revision 2",
    theme: "light" as const,
    icon: FileText,
  },
  {
    step: "03",
    label: "Cited Project Brief",
    title: "Custom sections, tasks & version diffs",
    detail: "Every requirement links back to its transcript segment or intake answer",
    quote: "Scope (5 items) · 0 unverified owners · Diff v1 → v2",
    theme: "dark" as const,
    icon: FileDiff,
  },
  {
    step: "04",
    label: "Client Sign-Off",
    title: "White-label review & branded PDF",
    detail: "7-day revocable link with section-level comments locked to v2",
    quote: "Approved by Client Lead · Brief PDF + Change Order ready",
    theme: "light" as const,
    icon: ShieldCheck,
  },
];

export function DocumentStack3D() {
  const containerRef = useRef<HTMLDivElement>(null);
  const inView = useInView(containerRef, { amount: 0.1 });
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  const reduced = useClientReducedMotion();

  useEffect(() => {
    if (paused || reduced || !inView) return;
    const timer = setInterval(() => {
      setActive((prev) => (prev + 1) % stackLayers.length);
    }, 4400);
    return () => clearInterval(timer);
  }, [paused, reduced, inView]);

  function handleTabKeyDown(e: React.KeyboardEvent, index: number) {
    let next: number | null = null;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") {
      next = (index + 1) % stackLayers.length;
    } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
      next = (index - 1 + stackLayers.length) % stackLayers.length;
    } else if (e.key === "Home") {
      next = 0;
    } else if (e.key === "End") {
      next = stackLayers.length - 1;
    }
    if (next !== null) {
      e.preventDefault();
      setActive(next);
      document.getElementById(`doc-stack-tab-${stackLayers[next].step}`)?.focus();
    }
  }

  return (
    <div
      ref={containerRef}
      className="doc-stack-section"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
    >
      <div className="doc-stack-nav" role="tablist" aria-label="Brief pipeline layers">
        {stackLayers.map((layer, index) => {
          const Icon = layer.icon;
          const selected = active === index;
          return (
            <button
              key={layer.step}
              id={`doc-stack-tab-${layer.step}`}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={`doc-stack-panel-${layer.step}`}
              tabIndex={selected ? 0 : -1}
              className={`doc-stack-tab ${selected ? "active" : ""}`}
              onClick={() => setActive(index)}
              onKeyDown={(e) => handleTabKeyDown(e, index)}
            >
              <span className="doc-stack-tab-step">{layer.step}</span>
              <span className="doc-stack-tab-text">
                <strong>{layer.label}</strong>
                <small>{layer.title}</small>
              </span>
              <Icon size={16} aria-hidden="true" />
            </button>
          );
        })}
      </div>

      <div
        className="doc-stack-stage"
        role="button"
        tabIndex={0}
        aria-label="Cycle through 3D artifact layers"
        onClick={() => setActive((prev) => (prev + 1) % stackLayers.length)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            setActive((prev) => (prev + 1) % stackLayers.length);
          }
        }}
        title="Click to cycle through 3D artifact layers"
      >
        {stackLayers.map((layer, index) => {
          const offset = (index - active + stackLayers.length) % stackLayers.length;
          const Icon = layer.icon;
          const isFront = offset === 0;
          return (
            <motion.article
              key={layer.step}
              id={`doc-stack-panel-${layer.step}`}
              role="tabpanel"
              aria-labelledby={`doc-stack-tab-${layer.step}`}
              aria-hidden={!isFront}
              className={`doc-stack-card doc-stack-${layer.theme}`}
              initial={false}
              animate={
                reduced
                  ? {
                      opacity: isFront ? 1 : 0,
                      zIndex: isFront ? 4 : 1,
                    }
                  : {
                      z: isFront ? 42 : -offset * 46,
                      y: isFront ? 0 : -offset * 22,
                      x: isFront ? 0 : offset * 14,
                      rotateX: isFront ? 0 : 9,
                      rotateY: isFront ? 0 : -7,
                      scale: 1 - offset * 0.045,
                      opacity: offset === 3 ? 0.52 : 1 - offset * 0.12,
                    }
              }
              transition={{ type: "spring", stiffness: 210, damping: 24 }}
              style={{
                zIndex: stackLayers.length - offset,
                transformPerspective: 1200,
                transformStyle: "preserve-3d",
              }}
            >
              <div className="doc-stack-card-top">
                <span className="doc-stack-badge">
                  <Icon size={13} aria-hidden="true" />
                  {layer.step} / {layer.label}
                </span>
                <span className="doc-stack-hint">
                  {isFront ? "Active layer · Click to cycle" : ""}
                </span>
              </div>
              <h3>{layer.title}</h3>
              <p>{layer.detail}</p>
              <blockquote>{layer.quote}</blockquote>
            </motion.article>
          );
        })}
      </div>
    </div>
  );
}

export function TiltCard3D({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  const cardRef = useRef<HTMLDivElement>(null);
  const rectRef = useRef<DOMRect | null>(null);
  const reduced = useClientReducedMotion();

  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const sx = useSpring(x, { stiffness: 260, damping: 22 });
  const sy = useSpring(y, { stiffness: 260, damping: 22 });

  const rotateX = useTransform(sy, [-0.5, 0.5], [7, -7]);
  const rotateY = useTransform(sx, [-0.5, 0.5], [-7, 7]);

  function handleEnter() {
    if (reduced || !cardRef.current) return;
    rectRef.current = cardRef.current.getBoundingClientRect();
  }

  function handleMove(e: React.MouseEvent<HTMLDivElement>) {
    if (reduced || !cardRef.current) return;
    const rect = rectRef.current ?? cardRef.current.getBoundingClientRect();
    rectRef.current = rect;
    if (rect.width > 0 && rect.height > 0) {
      x.set((e.clientX - rect.left) / rect.width - 0.5);
      y.set((e.clientY - rect.top) / rect.height - 0.5);
    }
  }

  function handleLeave() {
    rectRef.current = null;
    x.set(0);
    y.set(0);
  }

  return (
    <motion.div
      ref={cardRef}
      className={`tilt-card-3d ${className}`.trim()}
      onMouseEnter={handleEnter}
      onMouseMove={handleMove}
      onMouseLeave={handleLeave}
      style={
        reduced
          ? undefined
          : {
              transformPerspective: 950,
              transformStyle: "preserve-3d",
              rotateX,
              rotateY,
            }
      }
      whileHover={reduced ? undefined : { y: -4, scale: 1.015 }}
      transition={{ duration: 0.2 }}
    >
      {children}
    </motion.div>
  );
}
