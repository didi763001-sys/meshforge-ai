import { NextResponse } from "next/server";
import { GENERATION_COST, RECHARGE_AMOUNT, type CreditsState } from "@/lib/credits";
import { getStore } from "@/lib/server/credit-store";
import { toPublicError } from "@/lib/server/fal";
import { clientIp, formatWait, rateLimit } from "@/lib/server/rate-limit";
import { assertSameOrigin } from "@/lib/server/security";
import { freeRechargeEnabled, getUserId } from "@/lib/server/user";
import type { ApiErrorBody } from "@/lib/types";

/**
 *   GET  /api/credits  → solde de l'utilisateur courant
 *   POST /api/credits  → recharge (+100) — gratuite en mode démo.
 *
 * Pour un vrai paiement : supprime le POST et crédite le compte depuis le
 * webhook de ton prestataire (ex. Stripe « checkout.session.completed »)
 * avec getStore().credit(userId, montant).
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function state(userId: string): Promise<CreditsState> {
  return {
    balance: await getStore().getBalance(userId),
    cost: GENERATION_COST,
    canRecharge: freeRechargeEnabled(),
    rechargeAmount: RECHARGE_AMOUNT,
  };
}

function errorResponse(err: unknown) {
  const e = toPublicError(err);
  if (e.status >= 500) console.error("[credits]", err);
  const message = e.code === "internal_error" ? "Le service de crédits est momentanément indisponible." : e.message;
  return NextResponse.json<ApiErrorBody>({ error: message, code: e.code }, { status: e.status, headers: { "Cache-Control": "no-store" } });
}

export async function GET(req: Request) {
  try {
    const limit = await rateLimit(`credits:${clientIp(req)}`, 120, 10 * 60_000, { durable: false });
    if (!limit.ok) {
      return NextResponse.json<ApiErrorBody>({ error: `Trop de requêtes. Réessaie dans ${formatWait(limit.retryAfter)}.`, code: "rate_limited" }, { status: 429 });
    }
    const userId = await getUserId();
    return NextResponse.json(await state(userId), { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    if (!freeRechargeEnabled()) {
      return NextResponse.json<ApiErrorBody>({ error: "La recharge gratuite est désactivée sur ce serveur.", code: "recharge_disabled" }, { status: 403 });
    }
    const limit = await rateLimit(`recharge:${clientIp(req)}`, 5, 10 * 60_000);
    if (!limit.ok) {
      return NextResponse.json<ApiErrorBody>({ error: `Trop de recharges. Réessaie dans ${formatWait(limit.retryAfter)}.`, code: "rate_limited" }, { status: 429 });
    }
    const userId = await getUserId();
    await getStore().credit(userId, RECHARGE_AMOUNT);
    return NextResponse.json(await state(userId));
  } catch (err) {
    return errorResponse(err);
  }
}
