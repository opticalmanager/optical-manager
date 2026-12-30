import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Reveal, Stage } from "./Reveal";
import TrialButton from "./TrialButton";
import { BTN_PRIMARY, BTN_SECONDARY, CONTAINER } from "./ui";

/** Closing call to action on the inner public pages. */
export default function CtaBand({
  title = "See it with your own stock and bills.",
  body = "Try it for 14 days. Our team sets up your access on WhatsApp.",
}: {
  title?: string;
  body?: string;
}) {
  return (
    <section data-tone="mint" className={`${CONTAINER} py-12 sm:py-16`}>
      <Reveal>
        <div className="lp-ring flex flex-col gap-4 rounded-2xl p-5 sm:flex-row sm:flex-wrap sm:items-center lg:flex-nowrap lg:px-7">
          <Stage className="hidden shrink-0 sm:block">
            <Image src="/images/eva/eva-mascot-sm.png" alt="" width={64} height={64} className="lp-a-float size-14" />
          </Stage>
          <div className="min-w-0 flex-1">
            <h2 className="text-balance text-xl font-bold leading-tight tracking-[-0.02em] text-slate-900">{title}</h2>
            <p className="mt-1 text-sm leading-relaxed text-slate-600">{body}</p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <TrialButton className={BTN_PRIMARY}>
              Get your 14-day trial
              <ArrowRight className="lp-arrow size-4" aria-hidden="true" />
            </TrialButton>
            <Link href="/#contact" className={BTN_SECONDARY}>
              Book a live demo
            </Link>
          </div>
        </div>
      </Reveal>
    </section>
  );
}
