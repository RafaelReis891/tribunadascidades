import { applyPayment, asaas, asaasPaymentId, AsaasError, json, readJson, shopDb, ShopError, shopEnvironment, uuid,
    type Order, type Payment } from "../_shared/classified-asaas.ts";

const events = new Set([
    "PAYMENT_CREATED", "PAYMENT_UPDATED", "PAYMENT_CONFIRMED", "PAYMENT_RECEIVED", "PAYMENT_OVERDUE",
    "PAYMENT_DELETED", "PAYMENT_RESTORED", "PAYMENT_REFUNDED", "PAYMENT_PARTIALLY_REFUNDED",
    "PAYMENT_REFUND_IN_PROGRESS", "PAYMENT_REFUND_DENIED",
]);

async function tokenMatches(actual: string, expected: string) {
    const encoder = new TextEncoder();
    const hash = (value: string) => crypto.subtle.digest("SHA-256", encoder.encode(value));
    const [a, b] = await Promise.all([hash(actual), hash(expected)]);
    const left = new Uint8Array(a);
    const right = new Uint8Array(b);
    let difference = 0;
    for (let i = 0; i < left.length; i++) difference |= left[i] ^ right[i];
    return difference === 0;
}

Deno.serve(async req => {
    if (req.method !== "POST") return json({ error: "Método inválido." }, 405);
    const secret = Deno.env.get("ASAAS_WEBHOOK_TOKEN");
    if (!secret) return json({ error: "Webhook indisponível." }, 503);
    const given = req.headers.get("asaas-access-token");
    if (!given || !(await tokenMatches(given, secret))) return json({ error: "Acesso negado." }, 401);

    try {
        const body = await readJson(req);
        const type = body.event;
        if (typeof type !== "string" || !events.has(type)) return json({ status: "ignored" });
        const eventId = body.id;
        const hint = body.payment as Partial<Payment> | undefined;
        if (typeof eventId !== "string" || !/^evt_[\w&-]{4,180}$/.test(eventId) ||
            !hint || typeof hint.id !== "string" || !asaasPaymentId.test(hint.id)) {
            return json({ error: "Evento inválido." }, 400);
        }
        const environment = shopEnvironment();
        const db = shopDb();
        const { data: seen, error: seenError } = await db.from("classified_shop_events")
            .select("event_id").eq("environment", environment).eq("event_id", eventId).maybeSingle();
        if (seenError) throw new Error("Falha ao consultar evento.");
        if (seen) return json({ status: "duplicate" });

        let payment: Payment | undefined;
        try {
            payment = await asaas(environment)<Payment>("/payments/" + encodeURIComponent(hint.id));
        } catch (error) {
            if (!(error instanceof AsaasError) || error.status !== 404 || type !== "PAYMENT_DELETED") throw error;
        }
        if (!payment) {
            const { data, error } = await db.from("classified_shop_orders").select("*")
                .eq("provider_payment", hint.id).eq("environment", environment).maybeSingle();
            if (error) throw new Error("Falha ao consultar pedido.");
            if (!data) return json({ status: "ignored" });
            const order = data as Order;
            payment = { id: hint.id, customer: order.provider_customer || "", externalReference: order.id,
                value: order.total_cents / 100, status: "DELETED", billingType: "PIX" };
            return json({ status: await applyPayment(db, order, payment, eventId, type) });
        }
        if (payment.id !== hint.id || !uuid.test(payment.externalReference || "") || payment.billingType !== "PIX") {
            return json({ status: "ignored" });
        }

        const { data, error } = await db.from("classified_shop_orders").select("*")
            .eq("id", payment.externalReference).eq("environment", environment).maybeSingle();
        if (error) throw new Error("Falha ao identificar pedido.");
        if (!data) return json({ status: "ignored" });
        const status = await applyPayment(db, data as Order, payment, eventId, type);
        return json({ status });
    } catch (error) {
        if (error instanceof ShopError && error.status === 400) return json({ error: error.message }, 400);
        console.error("asaas-classified-webhook:", error instanceof ShopError && error.code ? error.code :
            error instanceof AsaasError ? error.message : "reconciliation_failed");
        return json({ error: "Não foi possível processar o evento." }, 503);
    }
});
