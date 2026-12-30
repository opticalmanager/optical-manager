"use client";

import { useState, useTransition, type ComponentProps } from "react";
import { CheckCircle2, Mail, MessageCircle, Phone, Send } from "lucide-react";
import { toast } from "sonner";
import { submitContactInquiryAction } from "@/actions/contact.actions";
import { CONTACT } from "@/lib/seo/site";
import { toIndianMobile } from "@/utils/phone-input";
import { Reveal } from "./Reveal";
import { BTN_PRIMARY, BTN_SECONDARY, Section, SectionHeading } from "./ui";

const FOUNDERS = [
  { name: "Gaurav Tiwari", role: "Co-Founder, Technology", phone: CONTACT.phonePrimary, whatsapp: CONTACT.whatsappPrimary },
  { name: "Deepak Mishra", role: "Co-Founder, UI/UX", phone: CONTACT.phoneSecondary, whatsapp: CONTACT.whatsappSecondary },
];

const INPUT =
  "mt-1.5 w-full rounded-lg border border-[#c9d6e8] bg-white px-3.5 py-2 text-base text-slate-900 sm:text-sm transition focus:border-[#2563eb] focus:outline-none focus:ring-4 focus:ring-[#2563eb]/15";
const ICON_LINK =
  "grid size-9 place-items-center rounded-full border border-[#c9d9f2] bg-white text-[#2563eb] transition hover:-translate-y-0.5 hover:border-[#2563eb] hover:bg-[#2563eb] hover:text-white";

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
    <Section id="contact" tone="mint">
      <div className="grid gap-8 lg:grid-cols-[0.85fr_1.15fr] lg:gap-12">
        <div>
          <SectionHeading id="contact-heading" align="left" title="See your own shop" accent="running on it.">
            Book a live demo or ask us anything. You talk directly to the people
            who build Optical Manager.
          </SectionHeading>

          <Reveal delay={80}>
            <ul className="mt-5 grid gap-2.5">
              {FOUNDERS.map((person) => (
                <li key={person.name} data-glow className="lp-card flex items-center justify-between gap-4 p-3.5">
                  <div>
                    <p className="font-semibold text-slate-900">{person.name}</p>
                    <p className="text-sm text-slate-600">{person.role}</p>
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
            <a href={`mailto:${CONTACT.email}`} className="mt-4 inline-flex items-center gap-2 text-[15px] font-semibold text-[#1d4ed8] underline-offset-4 hover:underline">
              <Mail className="size-4" aria-hidden="true" />
              {CONTACT.email}
            </a>
            <p className="mt-1.5 text-sm text-slate-600">
              Monday to Saturday, 9 AM to 7 PM. {CONTACT.addressLocality}, India.
            </p>
          </Reveal>
        </div>

        <Reveal delay={100} className="lp-card p-4 sm:p-5">
          {submitted ? (
            <div className="flex h-full flex-col items-center justify-center py-12 text-center" role="status">
              <CheckCircle2 className="size-12 text-emerald-600" aria-hidden="true" />
              <h3 className="mt-4 text-xl font-bold tracking-[-0.02em] text-slate-900">Message sent</h3>
              <p className="mt-2 max-w-sm leading-relaxed text-slate-600">
                Thank you. We will call or WhatsApp you on the number you gave.
              </p>
              <button type="button" onClick={() => setSubmitted(false)} className={`${BTN_SECONDARY} mt-6`}>
                Send another message
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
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
                <textarea id="contact-message" name="message" required rows={3} className={`${INPUT} resize-none`} />
              </div>
              <button type="submit" disabled={isPending} className={`${BTN_PRIMARY} w-full disabled:opacity-60 sm:w-auto`}>
                {isPending ? "Sending…" : "Book my demo"}
                <Send className="lp-arrow size-4" aria-hidden="true" />
              </button>
            </form>
          )}
        </Reveal>
      </div>
    </Section>
  );
}
