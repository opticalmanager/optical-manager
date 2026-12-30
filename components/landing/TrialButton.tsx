"use client";

import { useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import dynamic from "next/dynamic";

/** Loaded on first click, so the form never weighs on page load. */
const DemoRequestModal = dynamic(() => import("./DemoRequestModal"), { ssr: false });

/**
 * The one trial call to action used across the public site.
 * The dialog renders in a portal: inside a blurred or transformed parent
 * (such as the navbar) `position: fixed` would be clipped to that parent.
 */
export default function TrialButton({
  children = "Get your 14-day trial",
  className = "",
  onOpen,
}: {
  children?: ReactNode;
  className?: string;
  onOpen?: () => void;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => {
          onOpen?.();
          setOpen(true);
        }}
        className={className}
      >
        {children}
      </button>
      {open &&
        createPortal(
          <DemoRequestModal isOpen onClose={() => setOpen(false)} />,
          document.body
        )}
    </>
  );
}
