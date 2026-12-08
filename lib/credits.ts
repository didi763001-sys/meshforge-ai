/** Règles du système de crédits (partagées client / serveur). */
export const GENERATION_COST = 10;
export const INITIAL_CREDITS = 50;
export const RECHARGE_AMOUNT = 100;

export interface CreditsState {
  balance: number;
  cost: number;
  /** Recharge gratuite autorisée (mode local / démo). */
  canRecharge: boolean;
  rechargeAmount: number;
}
