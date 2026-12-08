import type { PublicCoachAccount } from "./store";

export function isAdmin(account: PublicCoachAccount | null | undefined) {
  return account?.role === "admin";
}

export function isCertifiedCoach(account: PublicCoachAccount | null | undefined) {
  return account?.role === "coach" && account.certStatus === "certified";
}

export function canUseCoachMain(account: PublicCoachAccount | null | undefined) {
  return isCertifiedCoach(account);
}
