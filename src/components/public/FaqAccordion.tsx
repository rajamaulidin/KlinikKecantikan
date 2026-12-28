"use client";

import { useState } from "react";
import { Minus, Plus } from "lucide-react";
import type { ClinicFaqItem } from "@/config/clinic";

interface FaqAccordionProps {
  items: ClinicFaqItem[];
}

export function FaqAccordion({ items }: FaqAccordionProps) {
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  return (
    <div className="border-t border-border">
      {items.map((item, idx) => {
        const isOpen = openIndex === idx;
        const panelId = `faq-panel-${idx}`;
        const triggerId = `faq-trigger-${idx}`;

        return (
          <div key={item.question} className="border-b border-border">
            <h3 className="m-0">
              <button
                id={triggerId}
                type="button"
                aria-expanded={isOpen}
                aria-controls={panelId}
                onClick={() => setOpenIndex(isOpen ? null : idx)}
                className="flex min-h-[52px] w-full items-center justify-between gap-4 bg-transparent py-3.5 text-left text-base font-semibold text-ink transition-colors hover:text-emerald"
              >
                <span>{item.question}</span>
                {isOpen ? (
                  <Minus
                    className="h-5 w-5 shrink-0 text-emerald"
                    aria-hidden="true"
                  />
                ) : (
                  <Plus
                    className="h-5 w-5 shrink-0 text-emerald"
                    aria-hidden="true"
                  />
                )}
              </button>
            </h3>
            <div
              id={panelId}
              role="region"
              aria-labelledby={triggerId}
              hidden={!isOpen}
              className="max-w-[68ch] pb-4 text-[0.95rem] leading-relaxed text-ink-muted"
            >
              {item.answer}
            </div>
          </div>
        );
      })}
    </div>
  );
}
