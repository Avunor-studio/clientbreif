"use client";

import { motion, useReducedMotion } from "motion/react";
import { ArrowRight, AudioLines, FileCheck2 } from "lucide-react";

export function TranscriptWalkthrough() {
  const reduced = useReducedMotion();

  return (
    <figure
      className="transcript-flow"
      aria-labelledby="transcript-flow-caption"
    >
      <figcaption id="transcript-flow-caption">
        From transcript moment to cited brief decision
      </figcaption>
      <div className="transcript-flow-grid">
        <motion.div
          className="transcript-flow-card transcript-flow-source"
          initial={
            reduced ? false : { rotateY: -7, translateZ: -18, opacity: 0.92 }
          }
          whileInView={
            reduced ? undefined : { rotateY: 0, translateZ: 0, opacity: 1 }
          }
          viewport={{ once: true, amount: 0.35 }}
          transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
          style={reduced ? undefined : { transformPerspective: 1100 }}
        >
          <div className="transcript-flow-label">
            <AudioLines size={16} aria-hidden="true" />
            <span>Transcript excerpt · 01:14</span>
          </div>
          <blockquote>
            “Let’s build a <mark>five-page site with a contact form.</mark>”
          </blockquote>
        </motion.div>

        <div className="transcript-flow-bridge" aria-hidden="true">
          <span />
          <ArrowRight size={17} />
          <span />
        </div>

        <motion.div
          className="transcript-flow-card transcript-flow-result"
          initial={
            reduced ? false : { rotateY: 7, translateZ: -18, opacity: 0.92 }
          }
          whileInView={
            reduced ? undefined : { rotateY: 0, translateZ: 0, opacity: 1 }
          }
          viewport={{ once: true, amount: 0.35 }}
          transition={{ duration: 0.6, delay: 0.12, ease: [0.22, 1, 0.36, 1] }}
          style={reduced ? undefined : { transformPerspective: 1100 }}
        >
          <div className="transcript-flow-label">
            <FileCheck2 size={16} aria-hidden="true" />
            <span>Brief decision · Source linked</span>
          </div>
          <p>Build a five-page website with a contact form.</p>
        </motion.div>
      </div>
    </figure>
  );
}
