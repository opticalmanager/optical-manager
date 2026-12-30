"use client";

import { useState, useTransition, type ComponentProps } from "react";
import { CheckCircle2, Mail, MessageCircle, Phone, Send } from "lucide-react";
import { toast } from "sonner";
import { submitContactInquiryAction } from "@/actions/contact.actions";
import { CONTACT } from "@/lib/seo/site";
import { toIndianMobile } from "@/utils/phone-input";
import { Reveal } from "./Reveal";
import { BTN_PRIMARY, BTN_SECONDARY, CONTAINER, SectionHeading } from "./ui";

const FOUNDERS = [
  { name: "Gaurav Tiwari", role: "Co-Founder, Technology", phone: CONTACT.phonePrimary, whatsapp: CONTACT.whatsappPrimary },
  { name: "Deepak Mishra", role: "Co-Founder, UI/UX", phone: CONTACT.phoneSecondary, whatsapp: CONTACT.whatsappSecondary },
];

const INPUT =
  "mt-1.5 w-full rounded-xl border border-[#c9d6e8] bg-white px-3.5 py-2.5 text-base text-slate-900 transition focus:border-[#2563eb] focus:outline-none focus:ring-4 focus:ring-[#2563eb]/15";
const ICON_LINK =
  "grid size-11 place-items-center rounded-full border border-[#c9d9f2] bg-white text-[#2563eb] transition-colors hover:border-[#2563eb] hover:bg-[#2563eb] hover:text-white";

function Field({ id, label, ...input }: { id: string; label: string } & ComponentProps<"input">) {
  return (
    <div>
      <label htmlFor={id} className="text-sm font-semibold text-slate-800">
        {label}
        {!input.required && <span className="font-normal text-slate-500"> (optional)</span>}
      </label>
      <input id={id} className={INPUT} {...input} />
    </div>
  );
}

export default function ContactSection() {
  const [isPending, startTransition] = useTransition();
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    startTransition(async () => {
      const res = await submitContactInquiryAction(formData);
      if (res.success) {
        setSubmitted(true);
        toast.success(res.message);
      } else {
        toast.error(res.message);
      }
    });
  };

  return (
    <section id="contact" aria-labelledby="contact-heading" className="scroll-mt-20 bg-[linear-gradient(180deg,#eaf2ff_0%,#dbe9ff_100%)] py-16 sm:py-24">
      <div className={`${CONTAINER} grid gap-10 lg:grid-cols-[0.85fr_1.15fr] lg:gap-16`}>
        <div>
          <SectionHeading id="contact-heading" align="left" title="See it running" accent="with your own shop in mind.">
            Book a live demo or ask anything. You will be talking to the people
            who build Optical Manager.
          </SectionHeading>

          <Reveal delay={80}>
            <ul className="mt-8 divide-y divide-[#bcd2f5] border-y border-[#bcd2f5]">
              {FOUNDERS.map((person) => (
                <li key={person.name} className="flex items-center justify-between gap-4 py-4">
                  <div>
                    <p className="font-semibold text-slate-900">{person.name}</p>
                    <p className="text-[15px] text-slate-600">{person.role}</p>
                  </div>
                  <div className="flex gap-2">
                    <a href={`tel:${person.phone.replace(/-/g, "")}`} aria-label={`Call ${person.name}`} className={ICON_LINK}>
                      <Phone className="size-[18px]" aria-hidden="true" />
                    </a>
                    <a href={`https://wa.me/${person.whatsapp}`} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp ${person.name}`} className={ICON_LINK}>
                      <MessageCircle className="size-[18px]" aria-hidden="true" />
                    </a>
                  </div>
                </li>
              ))}
            </ul>
            <a href={`mailto:${CONTACT.email}`} className="mt-5 inline-flex items-center gap-2.5 font-semibold text-[#1d4ed8] underline-offset-4 hover:underline">
              <Mail className="size-4" aria-hidden="true" />
              {CONTACT.email}
            </a>
            <p className="mt-2 text-[15px] text-slate-600">
              Monday to Saturday, 9 AM to 7 PM. {CONTACT.addressLocality}, India.
            </p>
          </Reveal>
        </div>

        <Reveal delay={100} className="rounded-3xl border border-[#cfdef5] bg-white p-5 shadow-[0_40px_80px_-56px_rgba(30,64,175,0.6)] sm:p-8">
          {submitted ? (
            <div className="flex h-full flex-col items-center justify-center py-12 text-center" role="status">
              <CheckCircle2 className="size-12 text-emerald-600" aria-hidden="true" />
              <h3 className="mt-4 text-2xl font-bold tracking-[-0.02em] text-slate-900">Message sent</h3>
              <p className="mt-2 max-w-sm leading-relaxed text-slate-600">
                Thank you. We will call or WhatsApp you on the number you gave.
              </p>
              <button type="button" onClick={() => setSubmitted(false)} className={`${BTN_SECONDARY} mt-6`}>
                Send another message
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="contact-name" name="name" label="Your name" type="text" autoComplete="name" required />
                <Field
                  id="contact-phone"
                  name="phone"
                  label="Mobile number"
                  type="tel"
                  inputMode="numeric"
                  autoComplete="tel-national"
                  pattern="[6-9][0-9]{9}"
                  title="10-digit Indian mobile number"
                  onInput={(e) => {
                    e.currentTarget.value = toIndianMobile(e.currentTarget.value);
                  }}
                  required
                />
                <Field id="contact-email" name="email" label="Email" type="email" autoComplete="email" required />
                <Field id="contact-shop" name="shopName" label="Shop name" type="text" autoComplete="organization" />
              </div>
              <div>
                <label htmlFor="contact-message" className="text-sm font-semibold text-slate-800">
                  How can we help?
                </label>
                <textarea id="contact-message" name="message" required rows={4} className={`${INPUT} resize-none`} />
              </div>
              <button type="submit" disabled={isPending} className={`${BTN_PRIMARY} w-full disabled:opacity-60 sm:w-auto`}>
                {isPending ? "Sending…" : "Send message"}
                <Send className="size-4" aria-hidden="true" />
              </button>
            </form>
          )}
        </Reveal>
      </div>
    </section>
  );
}
