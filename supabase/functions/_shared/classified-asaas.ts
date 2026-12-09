import { createClient } from "npm:@supabase/supabase-js@2";

export const cors = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export const asaasPaymentId = /^pay_[a-zA-Z0-9_-]{1,120}$/;

export const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type Environment = "sandbox" | "production";
export type Payment = {
    id: string;
    customer: string;
    externalReference: string;
    billingType: string;
    status: string;
    value: number;
    deleted?: boolean;
};
export type Order = {
    account_months?: number | null;
    id: string;
    user_id: string;
    client_id: string | null;
    environment: Environment;
    status: string;
    total_cents: number;
    provider_customer: string | null;
    provider_payment: string | null;
    charge_claimed: boolean;
};

export class ShopError extends Error {
    constructor(public status: number, message: string, public code?: string) {
        super(message);
    }
}

export class AsaasError extends Error {
    constructor(public status: number) {
        super("Asaas HTTP " + status);
    }
}

function env(name: string) {
    const value = Deno.env.get(name);
    if (!value) throw new ShopError(503, "O pagamento está indisponível neste ambiente.");
    return value;
}

export function shopEnvironment(): Environment {
    const mode = Deno.env.get("ASAAS_ENV") || "sandbox";
    if (mode !== "production" && mode !== "sandbox") throw new ShopError(503, "Ambiente de pagamento inválido.");
    return mode;
}

export function shopDb() {
    const keys = Deno.env.get("SUPABASE_SECRET_KEYS");
    const key = keys ? JSON.parse(keys).default || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") : Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!key) throw new ShopError(503, "Serviço de pagamento indisponível.");
    return createClient(env("SUPABASE_URL"), key, {
        auth: { persistSession: false, autoRefreshToken: false },
    });
}

export type ShopDb = ReturnType<typeof shopDb>;

export function asaas(environment: Environment) {
    const base = environment === "sandbox" ? "https://api-sandbox.asaas.com/v3" : "https://api.asaas.com/v3";
    const key = env("ASAAS_API_KEY");
    return async <T>(path: string, body?: object): Promise<T> => {
        const response = await fetch(base + path, {
            method: body ? "POST" : "GET",
            headers: {
                "access_token": key,
                "Content-Type": "application/json",
                "User-Agent": "TribunaDasCidades/1.0",
            },
            body: body ? JSON.stringify(body) : undefined,
            signal: AbortSignal.timeout(10_000),
        });
        if (!response.ok) throw new AsaasError(response.status);
        return await response.json() as T;
    };
}

export function json(body: object, status = 200) {
    return Response.json(body, { status, headers: { ...cors, "Cache-Control": "no-store" } });
}

export async function readJson(req: Request) {
    const text = await req.text();
    if (text.length > 65_536) throw new ShopError(413, "Solicitação muito grande.");
    try {
        const body = JSON.parse(text);
        if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error();
        return body as Record<string, unknown>;
    } catch {
        throw new ShopError(400, "Dados inválidos.");
    }
}

export async function applyPayment(db: ShopDb, order: Order, payment: Payment, eventId: string, type: string) {
    const invalidField = payment.externalReference !== order.id ? "reference" :
        payment.billingType !== "PIX" ? "billing_type" :
        !asaasPaymentId.test(payment.id) ? "payment_id" :
        !Number.isFinite(payment.value) ? "amount" : null;
    if (invalidField) {
        throw new ShopError(502, "A cobrança não corresponde ao pedido.", "reconciliation_invalid_" + invalidField);
    }
    const { data, error } = await db.rpc("classified_shop_apply_payment", {
        p_order: order.id, p_environment: order.environment, p_payment: payment.id,
        p_customer: payment.customer, p_cents: Math.round(payment.value * 100),
        p_status: payment.deleted ? "DELETED" : payment.status, p_event: eventId, p_type: type,
    });
    if (error) {
        const dbCode = /^[A-Z0-9]{5,10}$/.test(error.code) ? error.code : "unknown";
        throw new ShopError(502, "O Supabase não conseguiu registrar a situação da cobrança.",
            "reconciliation_db_" + dbCode);
    }
    return data as string;
}

export function saoPauloDate(offsetDays: number) {
    const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
    const due = new Date(today + "T00:00:00Z");
    due.setUTCDate(due.getUTCDate() + offsetDays);
    return due.toISOString().slice(0, 10);
}
