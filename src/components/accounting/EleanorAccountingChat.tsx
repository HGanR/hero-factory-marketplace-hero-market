"use client";

import { useCallback } from "react";
import { FloatingNPCChat } from "@/components/npc/FloatingNPCChat";
import {
  buildEleanorAccountingPostGreeting,
  handleEleanorAccountingMessage,
} from "@/lib/accounting/pre-accounting/eleanor-guided";
import { useOptionalAccountingPreAccounting } from "./AccountingPreAccountingContext";

const ELEANOR_NPC_ID = "gt-eleanor-voss";

const INITIAL_GREETING = [
  "I’m **Eleanor**, your **pre-accounting intake** assistant. I help you organize books, documents, and summaries so a **licensed tax preparer or CPA** can review and finalize your return positions.",
  "",
  "Tell me your **entity type** (e.g. sole proprietor, S-corp), **tax year**, and whether your books are **cash** or **accrual**. Ask for **missing documents**, **quarterly** checklists, **probable forms**, or a **handoff** summary anytime.",
  "",
  "**Important:** I am not a CPA, EA, or attorney. Filing positions and submissions require **professional review**.",
].join("\n");

/**
 * Accounting workspace — floating trigger uses REALITY-style neon preset; chat runs guided pre-accounting flow with optional server-backed context.
 */
export function EleanorAccountingChat() {
  const ctx = useOptionalAccountingPreAccounting();
  const serverWorkspace = ctx?.serverWorkspace ?? null;

  const guidedHandler = useCallback(
    async (message: string) => {
      // Guided intake accepts commands, not financial records. Fail closed on
      // unrecognized free text; this is not a general-purpose PII detector.
      const command = message.trim().replace(/\s+/g, " ");
      const allowed = /^(?:(?:set entity to )?(?:individual|sole proprietor|single member llc|partnership|s-corp|c-corp|trust|estate|nonprofit)|(?:tax year )?20\d{2}|cash(?: basis)?|accrual(?: basis)?|unknown|help|missing documents|quarterly(?: q[1-4])?|handoff summary|probable forms|what next|ledger review|(?:yes|no) (?:employees|contractors|payroll service|loans|mileage|home office|inventory|bank accounts|credit cards|payment processors))\??$/i;
      if (command.length > 80 || !allowed.test(command)) {
        return { reply: "For privacy, use short intake commands only. Do not enter names, account numbers, routing numbers, tax IDs or statement contents. Try: Missing documents, What next, or Tax year 2026." };
      }
      try {
        return await handleEleanorAccountingMessage(command, { serverWorkspace });
      } catch {
        return { reply: "Unable to complete this intake command. Please try again." };
      }
    },
    [serverWorkspace]
  );

  const postGreetingBuilder = useCallback(
    () => buildEleanorAccountingPostGreeting({ serverWorkspace }),
    [serverWorkspace]
  );

  return (
    <FloatingNPCChat
      npcId={ELEANOR_NPC_ID}
      floatingTriggerPreset="reality_neon"
      panelTitle="Eleanor · Pre-accounting intake"
      bubbleLabel="ELEANOR"
      bubbleAriaLabel="Open Eleanor — pre-accounting assistant for tax preparer handoff"
      avatarSrc="/npc/eleanor-avatar.png"
      avatarAlt="Eleanor — pre-accounting intake"
      inputPlaceholder="Use short intake commands; never enter financial identifiers"
      initialGreeting={INITIAL_GREETING}
      guidedHandler={guidedHandler}
      postGreetingBuilder={postGreetingBuilder}
      className="border-cyan-500/35 shadow-[0_8px_40px_rgba(0,209,255,0.12)]"
    />
  );
}
