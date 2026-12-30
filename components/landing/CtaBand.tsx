import Image from "next/image";
import Link from "next/link";
import { Stage } from "./Reveal";
import TrialButton from "./TrialButton";
import { CONTAINER } from "./ui";

/** Closing call to action on the inner public pages. */
export default function CtaBand({
  title = "See it with your own shop's stock and bills.",
  body = "Request a 14-day trial and our team will set up your access on WhatsApp.",
}: {
  title?: string;
  body?: string;
}) {
  return (
    <section className={`${CONTAINER} py-16 sm:py-24`}>
      <div className="relative overflow-hidden rounded-3xl bg-[#1d4ed8] px-6 py-10 text-white sm:px-12 sm:py-14">
        <div className="relative z-10 max-w-xl">
          <h2 className="text-balance text-3xl font-bold leading-[1.12] tracking-[-0.03em] sm:text-4xl">{title}</h2>
          <p className="mt-3 text-lg leading-relaxed text-blue-100">{body}</p>
          <div className="mt-7 flex flex-wrap gap-3">
            <TrialButton className="h-11 cursor-pointer rounded-full bg-white px-5 text-sm font-semibold text-[#1d4ed8] transition hover:bg-blue-50 active:scale-[0.98]">
              Request 14-day trial
            </TrialButton>
            <Link href="/#contact" className="inline-flex h-11 items-center rounded-full border border-white/40 px-5 text-sm font-semibold transition hover:bg-white/10">
              Book a live demo
            </Link>
          </div>
        </div>
        <Stage className="absolute -bottom-10 right-6 hidden lg:block">
          <Image src="/images/eva/eva-mascot.png" alt="" width={300} height={300} className="lp-a-float size-72" />
        </Stage>
      </div>
    </section>
  );
}
