export type ReferralPeer = { id: string; name: string };
export type ReferralHistory = { eligible: boolean; count: number; people: (ReferralPeer & { joined_at: string })[] };
export type ReferralMessage = { id: number; sender_id: string; body: string; created_at: string };
export type ReferralThread = { name: string; messages: ReferralMessage[] };
