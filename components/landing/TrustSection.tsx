import { Headset, Lock, ReceiptIndianRupee, WifiOff } from "lucide-react";
import { Reveal } from "./Reveal";
import { CARD, Section, SectionHeading } from "./ui";

/** Every line is checkable against shipped behaviour or the published terms. */
const PROMISES = [
  { icon: ReceiptIndianRupee, accent: "blue", title: "GST done properly", body: "Mixed HSN codes and rates on one bill, split into CGST, SGST or IGST." },
  { icon: WifiOff, accent: "amber", title: "No internet, no problem", body: "Install it and keep billing offline. It syncs when you reconnect." },
  { icon: Lock, accent: "rose", title: "Your records stay yours", body: "Every business is kept separate. Managers see only their shops." },
  { icon: Headset, accent: "teal", title: "A person picks up", body: "Call or WhatsApp the makers, Monday to Saturday, 9 AM to 7 PM." },
];

export default function TrustSection() {
  return (
    <Section id="trust" tone="mint">
      <SectionHeading id="trust-heading" title="Built for the way" accent="Indian optical shops work." />
      <ul className="mt-7 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {PROMISES.map(({ icon: Icon, accent, title, body }, i) => (
          <li key={title}>
            <Reveal delay={i * 70} className="h-full">
              <div data-glow data-accent={accent} className={`${CARD} flex h-full gap-3 p-3.5 sm:block sm:p-4`}>
                <span className="lp-tile"><Icon className="size-[18px]" aria-hidden="true" /></span>
                <div>
                  <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-slate-900 sm:mt-3">{title}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-slate-600">{body}</p>
                </div>
              </div>
            </Reveal>
          </li>
        ))}
      </ul>
    </Section>
  );
}
