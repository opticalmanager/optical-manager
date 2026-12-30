import { Headset, Lock, ReceiptIndianRupee, WifiOff } from "lucide-react";
import { Reveal } from "./Reveal";
import { CONTAINER, SectionHeading } from "./ui";

/** Every line is checkable against shipped behaviour or the published terms. */
const PROMISES = [
  { icon: ReceiptIndianRupee, title: "GST done properly", body: "Different HSN codes and tax rates on the same bill, split into CGST, SGST or IGST." },
  { icon: WifiOff, title: "Works through a power cut", body: "Install it on a laptop or phone. Billing continues offline and syncs when you reconnect." },
  { icon: Lock, title: "Your records stay yours", body: "Each business is kept separate, and managers see only the shops you give them." },
  { icon: Headset, title: "A person picks up", body: "WhatsApp or call the team that builds it, Monday to Saturday, 9 AM to 7 PM." },
];

export default function TrustSection() {
  return (
    <section id="trust" aria-labelledby="trust-heading" className="scroll-mt-20 bg-white py-16 sm:py-24">
      <div className={`${CONTAINER} grid gap-10 lg:grid-cols-[0.8fr_1.2fr] lg:gap-16`}>
        <SectionHeading id="trust-heading" align="left" title="Built for Indian optical shops," accent="on ordinary days and bad ones." />
        <Reveal delay={80}>
          <dl className="grid gap-x-10 gap-y-8 sm:grid-cols-2">
            {PROMISES.map(({ icon: Icon, title, body }) => (
              <div key={title}>
                <dt className="flex items-center gap-3 text-lg font-semibold tracking-[-0.015em] text-slate-900">
                  <Icon className="size-5 shrink-0 text-[#2563eb]" aria-hidden="true" />
                  {title}
                </dt>
                <dd className="mt-2 text-[15px] leading-relaxed text-slate-600">{body}</dd>
              </div>
            ))}
          </dl>
        </Reveal>
      </div>
    </section>
  );
}
