import "server-only";

export type CorrespondenceMember = {
  id: number;
  email: string;
};

export type CorrespondenceOutbound = {
  id: string;
  memberId: number;
  recipientEmail: string;
  gmailThreadId: string;
};

export type CorrespondenceAssociation = {
  senderEmail: string | null;
  memberId: number | null;
  outboundNotificationId: string | null;
  classification:
    | "UNMATCHED"
    | "MEMBER_ADDRESS_MATCH"
    | "THREAD_ADDRESS_MATCH"
    | "REVIEW_REQUIRED";
};

export function normalizeCorrespondenceAddress(
  value: string
): string | null {
  if (typeof value !== "string") return null;

  if (/[\r\n\x00-\x1f\x7f]/.test(value)) {
    return null;
  }

  const input = value.trim();

  if (!input || input.length > 998) return null;

  const bracketed = input.match(
    /^[^<>]*<([^<>]+)>$/
  );

  const address = (
    bracketed ? bracketed[1] : input
  ).trim().toLowerCase();

  if (
    address.length > 320 ||
    !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(address)
  ) {
    return null;
  }

  return address;
}

export function associateSkipperCorrespondence(
  senderHeader: string,
  gmailThreadId: string,
  members: CorrespondenceMember[],
  outbound: CorrespondenceOutbound[]
): CorrespondenceAssociation {
  const senderEmail =
    normalizeCorrespondenceAddress(senderHeader);

  const result: CorrespondenceAssociation = {
    senderEmail,
    memberId: null,
    outboundNotificationId: null,
    classification: "UNMATCHED",
  };

  if (!senderEmail) {
    return {
      ...result,
      classification: "REVIEW_REQUIRED",
    };
  }

  const matches = members.filter(
    member =>
      normalizeCorrespondenceAddress(member.email)
      === senderEmail
  );

  if (matches.length > 1) {
    return {
      ...result,
      classification: "REVIEW_REQUIRED",
    };
  }

  const threadMatches = outbound.filter(
    record =>
      record.gmailThreadId === gmailThreadId
  );

  if (matches.length === 0) {
    return threadMatches.length
      ? {
          ...result,
          classification: "REVIEW_REQUIRED",
        }
      : result;
  }

  const member = matches[0];

  const conflictingThread = threadMatches.some(
    record =>
      record.memberId !== member.id ||
      normalizeCorrespondenceAddress(
        record.recipientEmail
      ) !== senderEmail
  );

  if (conflictingThread) {
    return {
      ...result,
      classification: "REVIEW_REQUIRED",
    };
  }

  if (threadMatches.length > 0) {
    return {
      ...result,
      memberId: member.id,
      // All matching outbound records have already passed
      // member and recipient conflict checks above.
      // Select a stable reference for continuous conversations.
      outboundNotificationId:
        [...threadMatches]
          .map(record => record.id)
          .sort()[0],
      classification: "THREAD_ADDRESS_MATCH",
    };
  }

  return {
    ...result,
    memberId: member.id,
    classification: "MEMBER_ADDRESS_MATCH",
  };
}
