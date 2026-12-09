import { applyPayment, asaas, AsaasError, cors, json, readJson, saoPauloDate, shopDb, ShopError,
    shopEnvironment, uuid, type Order, type Payment, type ShopDb } from "../_shared/classified-asaas.ts";

function validateCart(value: unknown) {
    if (!Array.isArray(value) || value.length < 1 || value.length > 12) {
        throw new ShopError(400, "Adicione os planos desejados ao carrinho.");
    }
    const products = new Set<string>();
    for (const item of value) {
        if (!item || typeof item.productId !== "string" || !uuid.test(item.productId) ||
            !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 50 || products.has(item.productId)) {
            throw new ShopError(400, "Há um plano ou uma quantidade inválida no carrinho.");
        }
        products.add(item.productId);
    }
    return value.map(({ productId, quantity }) => ({ productId, quantity }));
}

function checkDigits(value: string, first: number, weight: (index: number, length: number) => number) {
    for (let length = first; length < value.length; length++) {
        const sum = [...value.slice(0, length)].reduce((total, character, index) =>
            total + (character.charCodeAt(0) - 48) * weight(index, length), 0);
        const remainder = sum % 11;
        const digit = remainder < 2 ? 0 : 11 - remainder;
        if (Number(value[length]) !== digit) return false;
    }
    return true;
}

function documentNumber(value: unknown, action: "checkout" | "resume") {
    const normalized = typeof value === "string" ? value.replace(/[.\s/\-]/g, "").toUpperCase() : "";
    const type = /^\d{11}$/.test(normalized) ? "CPF" : /^[A-Z0-9]{12}\d{2}$/.test(normalized) ? "CNPJ" : null;
    const valid = Boolean(type && !/^(.)\1+$/.test(normalized) && (type === "CPF"
        ? checkDigits(normalized, 9, (index, length) => length + 1 - index)
        : checkDigits(normalized, 12, (index, length) => 2 + ((length - 1 - index) % 8))));
    const result = { action, type, valid };
    if (!valid) {
        console.warn("classified-shop: document_validation", result);
        throw new ShopError(400, type ? `${type} inválido. Confira o documento do pagador.` :
            "Informe um CPF ou CNPJ válido do pagador.", "invalid_document");
    }
    console.info("classified-shop: document_validation", result);
    return normalized;
}

async function customerFor(db: ShopDb, order: Order, cpfCnpj: string) {
    if (order.provider_customer) return order.provider_customer;
    const call = asaas(order.environment);
    const reference = "tribuna-" + order.user_id;
    const found = await call<{ data: { id: string; cpfCnpj?: string }[] }>(
        "/customers?limit=10&externalReference=" + encodeURIComponent(reference),
    );
    let customerId = found.data.find(item => item.cpfCnpj === cpfCnpj)?.id;
    if (!customerId) {
        const { data, error } = await db.from("classified_clients").select("business_name,email")
            .eq("id", order.client_id).single();
        if (error || !data) throw new ShopError(409, "O cadastro do anunciante está indisponível.");
        const created = await call<{ id: string }>("/customers", {
            externalReference: reference, name: data.business_name, email: data.email, cpfCnpj,
            notificationDisabled: true,
        });
        customerId = created.id;
    }

    const { data, error } = await db.from("classified_shop_orders")
        .update({ provider_customer: customerId }).eq("id", order.id).is("provider_customer", null)
        .select("provider_customer").maybeSingle();
    if (error) throw new Error("Falha ao vincular cliente: " + error.code);
    if (data?.provider_customer) return data.provider_customer as string;
    const { data: current, error: readError } = await db.from("classified_shop_orders")
        .select("provider_customer").eq("id", order.id).single();
    if (readError || !current?.provider_customer) throw new Error("Cliente do pedido indisponível.");
    return current.provider_customer as string;
}

async function getPayment(order: Order, create: boolean, db: ShopDb) {
    const call = asaas(order.environment);
    if (order.provider_payment) {
        try {
            return await call<Payment>("/payments/" + encodeURIComponent(order.provider_payment));
        } catch (error) {
            if (!(error instanceof AsaasError) || error.status !== 404 || order.status !== "canceled") throw error;
            return null;
        }
    }
    if (!order.provider_customer) return null;
    const existing = await call<{ data: Payment[] }>(
        "/payments?limit=10&externalReference=" + encodeURIComponent(order.id),
    );
    const candidates = existing.data.filter(item => item.externalReference === order.id);
    if (candidates.length > 1) throw new ShopError(409, "Este pedido precisa de revisão. Informe o número do ticket ao Tribuna.");
    if (candidates.length === 1) return candidates[0];
    if (!create) return null;

    const { data: claim, error } = await db.from("classified_shop_orders")
        .update({ charge_claimed: true }).eq("id", order.id)
        .eq("charge_claimed", false).is("provider_payment", null).eq("status", "pending").not("client_id", "is", null)
        .select("id").maybeSingle();
    if (error) throw new Error("Falha ao reservar cobrança: " + error.code);
    if (!claim) return null;
    try {
        return await call<Payment>("/payments", {
            customer: order.provider_customer,
            billingType: "PIX",
            value: order.total_cents / 100,
            dueDate: saoPauloDate(1),
            description: order.account_months ? "Tribuna das Cidades · renovação da licença" : "Tribuna das Cidades · vagas de classificados",
            externalReference: order.id,
        });
    } catch (failure) {
        if (failure instanceof AsaasError && [400, 401, 403, 404, 422].includes(failure.status)) {
            await db.from("classified_shop_orders").update({ charge_claimed: false }).eq("id", order.id)
                .is("provider_payment", null);
        }
        // Sem confirmação do provedor, mantenha a reserva para não duplicar a cobrança.
        throw failure;
    }
}

Deno.serve(async req => {
    if (req.method === "OPTIONS") return new Response(null, { headers: cors });
    if (req.method !== "POST") return json({ error: "Método inválido." }, 405);
    let order: Order | undefined;
    let db: ShopDb | undefined;
    let stage = "auth";
    try {
        const token = req.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
        if (!token) return json({ error: "Entre na sua conta." }, 401);
        db = shopDb();
        const { data: auth, error: authError } = await db.auth.getUser(token);
        if (authError || !auth.user) return json({ error: "Sessão inválida. Entre novamente." }, 401);
        const body = await readJson(req);
        const environment = shopEnvironment();
        const checkout = body.action === "checkout";
        const resume = body.action === "resume";
        stage = "order";
        if (checkout || resume) {
            stage = "document";
            const cpfCnpj = documentNumber(body.document, checkout ? "checkout" : "resume");
            stage = "order";
            if (checkout) {
                const renewOrder = body.renewOrder == null ? null : body.renewOrder;
                if (typeof body.key !== "string" || !uuid.test(body.key) ||
                    (renewOrder !== null && (typeof renewOrder !== "string" || !uuid.test(renewOrder)))) {
                    return json({ error: "Dados do pedido inválidos." }, 400);
                }
                const accountMonths = body.accountMonths;
                const common = { p_user: auth.user.id, p_key: body.key, p_environment: environment };
                if (accountMonths != null && (typeof accountMonths !== "number" ||
                    ![1, 3, 6, 12].includes(accountMonths) || renewOrder ||
                    typeof body.accountPrice !== "number" || !Number.isInteger(body.accountPrice))) {
                    return json({ error: "Selecione um período de renovação válido." }, 400);
                }
                const { data, error } = await (accountMonths == null
                    ? db.rpc("classified_shop_create_order", {
                        ...common, p_items: renewOrder ? [] : validateCart(body.items), p_renew: renewOrder,
                    })
                    : db.rpc("classified_account_create_order", {
                        ...common, p_months: accountMonths, p_price: body.accountPrice,
                    })).single();
                if (error) {
                    if (error.code === "P0001") throw new ShopError(400, error.message);
                    throw new Error("Falha ao registrar pedido: " + error.code);
                }
                order = data as Order;
            }
            if (resume) {
                if (typeof body.orderId !== "string" || !uuid.test(body.orderId)) return json({ error: "Pedido inválido." }, 400);
                const { data, error } = await db.from("classified_shop_orders").select("*")
                    .eq("id", body.orderId).eq("user_id", auth.user.id).eq("environment", environment).maybeSingle();
                if (error) throw new Error("Falha ao consultar pedido: " + error.code);
                if (!data) return json({ error: "Pedido não encontrado." }, 404);
                order = data as Order;
            }
            if (order && order.status === "pending" && order.client_id) {
                const { data: account, error } = await db.from("classified_clients").select("status")
                    .eq("id", order.client_id).maybeSingle();
                if (error) throw new Error("Falha ao consultar conta: " + error.code);
                if (!account || account.status === "suspended") throw new ShopError(403, "Cadastro indisponível para compras.");
                stage = "customer";
                order.provider_customer = await customerFor(db, order, cpfCnpj);
            }
        } else if (body.action === "status" && typeof body.orderId === "string" && uuid.test(body.orderId)) {
            const { data, error } = await db.from("classified_shop_orders").select("*")
                .eq("id", body.orderId).eq("user_id", auth.user.id).eq("environment", environment).maybeSingle();
            if (error) throw new Error("Falha ao consultar pedido: " + error.code);
            if (!data) return json({ error: "Pedido não encontrado." }, 404);
            order = data as Order;
        } else return json({ error: "Operação inválida." }, 400);

        if (!order) throw new Error("Pedido ausente.");
        stage = "payment";
        const payment = await getPayment(order, checkout || resume, db);
        let status = order.status;
        if (payment) {
            stage = "reconciliation";
            status = await applyPayment(db, order, payment, "check-" + crypto.randomUUID(), "STATUS_CHECK");
            if (status === "mismatch") throw new ShopError(409, "A cobrança precisa de revisão pelo Tribuna.", "reconciliation_mismatch");
        }
        let pix;
        if (payment && status === "pending") {
            stage = "pix_qr";
            pix = await asaas(environment)<{ encodedImage: string; payload: string; expirationDate: string }>(
                "/payments/" + encodeURIComponent(payment.id) + "/pixQrCode",
            );
            if (typeof pix?.payload !== "string" || !pix.payload.trim()) {
                throw new ShopError(502, "O Asaas ainda não retornou o código Pix. Reabra o ticket e atualize a situação.",
                    "pix_payload_missing");
            }
        } else if (!payment && status === "pending") {
            console.info("classified-shop: pix_pending_without_payment", { orderId: order.id });
        }
        return json({ orderId: order.id, status, totalCents: order.total_cents, environment, pix,
            waiting: !payment && status === "pending" });
    } catch (error) {
        const code = (error instanceof ShopError && error.code) ||
            stage + (error instanceof AsaasError ? "_asaas_" + error.status : "_error");
        if (order && db) {
            await db.from("classified_shop_events").insert({
                environment: order.environment, event_id: "checkout-" + crypto.randomUUID(),
                event_type: "CHECKOUT_ERROR", order_id: order.id,
                outcome: code,
            });
        }
        if (code !== "invalid_document" && (!(error instanceof ShopError) || error.status >= 500 || error.code)) {
            console.error("classified-shop:", code, { orderId: order?.id });
        }
        if (error instanceof ShopError) return json({ error: error.message, code, orderId: order?.id }, error.status);
        let message = "Não foi possível concluir a consulta ao Pix. Veja o ticket e consulte-o novamente.";
        if (error instanceof AsaasError) {
            if ([401, 403].includes(error.status)) {
                message = "O Asaas recusou o acesso. Confira a chave de API, o ambiente e as permissões da conta.";
            } else if ([400, 422].includes(error.status) && stage === "customer") {
                message = "O Asaas não aceitou o cadastro do pagador. Confira o CPF ou CNPJ e os dados da conta do anunciante.";
            } else if ([400, 422].includes(error.status) && stage === "payment") {
                message = "O Asaas não aceitou a emissão da cobrança Pix. Confira se a conta está habilitada para receber Pix.";
            } else if (stage === "pix_qr") {
                message = "A cobrança foi encontrada, mas o QR Code não ficou disponível. Reabra o mesmo ticket para consultar.";
            }
        }
        return json({ error: message, code, orderId: order?.id }, 502);
    }
});
