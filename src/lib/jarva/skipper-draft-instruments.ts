import type { TrustDelegation } from "@/lib/skipper/trust-delegation";

export function assembleSkipperDraftInstruments(a: TrustDelegation) {
  const i = a.intake;
  const name = i.trustName ?? "";
  const notice = "DRAFT FOR COUNSEL REVIEW — NOT EXECUTED. Jurisdiction-specific law and execution requirements have not been verified.";
  const docs = [{kind:"trust_agreement",title:"Proposed trust agreement",text:[
    notice, name, "Article 1 — Parties and governing law",
    "Proposed settlor: "+i.grantor?.name, "Proposed trustee: "+i.trustee?.name,
    "Proposed governing jurisdiction: "+i.governingState,
    "Article 2 — Establishment and purpose",
    "The settlor proposes to establish the trust described herein, subject to lawful execution and transfer of property.",
    "Classification: "+a.revocability, "Purpose: "+a.purpose, i.objectives,
    i.spiritualOrEcclesiasticalNotes ?? "",
    "Article 3 — Beneficiaries", i.beneficiariesSummary,
    "Article 4 — Proposed trustee powers",a.trusteePowers,
    "Article 5 — Proposed distribution provisions",a.distributionTerms,
    "Article 6 — Proposed amendment and termination provisions",a.amendmentAndTerminationTerms,
    "Article 7 — Proposed incapacity and succession provisions",a.incapacityAndSuccessionTerms,
    "Execution provisions: reserved for jurisdiction-specific counsel review."
  ].join("\n\n")},{kind:"schedule_a",title:"Proposed Schedule A",text:[notice,name,"Proposed property — no transfer or title verification implied",i.assetScheduleNotesDraft].join("\n\n")}];
  if(a.certificateOfTrust) docs.push({kind:"certificate_of_trust",title:"Proposed Certificate of Trust",text:[notice,name,"Proposed settlor: "+i.grantor?.name,"Proposed trustee: "+i.trustee?.name,"Governing jurisdiction: "+i.governingState,"Revocability: "+a.revocability,"Proposed trustee powers: "+a.trusteePowers,"Trust execution date, cotrustee authority, revocation authority and statutory certification language: counsel to confirm. No certification of an existing trust is made."].join("\n\n")});
  if(a.beneficialInterest) docs.push({kind:"beneficial_interest",title:"Proposed Certificate of Beneficial Interest",text:[notice,name,"Proposed holder: "+a.beneficialInterest.ownerName,"Proposed denomination USD: "+a.beneficialInterest.denominationUSD,"Proposed authority: "+a.beneficialInterest.governingInstrumentAuthority,"No interest issued, value verified or backing assets confirmed."].join("\n\n")});
  return {status:"proposed_text_only" as const,documents:docs,reviewRequired:["Current governing law","Execution formalities","Trustee and beneficiary rights","Asset title and funding","Certificate authority and design asset ownership"],certificateDesign:a.certificateDesign??null};
}
