import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const authOptions = { persistSession: false, autoRefreshToken: false };
const redirectTo = Deno.env.get("PORTAL_ACCOUNT_REDIRECT_URL") ||
    "https://sgames.site/tribunadascidades/classificados/cliente.html";

function reply(status: number, body: Record<string, unknown>) {
    return Response.json(body, { status, headers: { ...cors, "Cache-Control": "no-store" } });
}

Deno.serve(async request => {
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });
    if (request.method !== "POST") return reply(405, { error: "Método inválido." });
    const authorization = request.headers.get("Authorization");
    if (!authorization?.startsWith("Bearer ")) return reply(401, { error: "Entre novamente no painel." });

    try {
        const url = Deno.env.get("SUPABASE_URL")!;
        const caller = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
            auth: authOptions, global: { headers: { Authorization: authorization } },
        });
        const { data: session, error: authError } = await caller.auth.getUser(authorization.slice(7));
        if (authError || !session.user) return reply(401, { error: "Entre novamente no painel." });
        const { data: allowed } = await caller.rpc("classified_is_admin");
        if (allowed !== true) return reply(403, { error: "Acesso restrito a administradores." });

        const body = await request.json().catch(() => null);
        if (!body || !["invite", "edit_email", "delete"].includes(body.action)) {
            return reply(400, { error: "Escolha uma ação válida." });
        }
        const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
        if (body.action !== "delete" && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
            return reply(400, { error: "Informe um e-mail válido." });
        }
        const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: authOptions });
        if (body.action === "invite") {
            const name = typeof body.business_name === "string" ? body.business_name.trim() : "";
            if (!name || name.length > 120) return reply(400, { error: "Informe o nome do anunciante." });
            const { error } = await admin.auth.admin.inviteUserByEmail(email, {
                redirectTo, data: { business_name: name, portal_invite: true },
            });
            return error ? reply(400, { error: error.message }) : reply(200, { ok: true });
        }

        const id = body.user_id;
        if (typeof id !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) {
            return reply(400, { error: "Conta inválida." });
        }
        const { data: profile, error: profileError } = await admin.from("classified_profiles")
            .select("role").eq("id", id).maybeSingle();
        if (profileError) return reply(500, { error: "Não foi possível verificar a conta." });
        if (id === session.user.id || profile?.role === "admin") {
            return reply(403, { error: "Contas administrativas são gerenciadas no painel do Supabase." });
        }
        if (body.action === "edit_email") {
            const { error } = await admin.auth.admin.updateUserById(id, { email });
            return error ? reply(400, { error: error.message }) : reply(200, { ok: true });
        }

        const { data: orders, error: orderError } = await admin.from("classified_shop_orders")
            .select("id").eq("user_id", id).limit(1);
        if (orderError) return reply(500, { error: "Não foi possível verificar o histórico de compras." });
        if (orders.length) return reply(409, { error: "Esta conta tem histórico de compras. Use Suspender acesso para mantê-lo." });

        const { error } = await admin.auth.admin.deleteUser(id);
        return error ? reply(400, { error: error.message }) : reply(200, { ok: true });
    } catch {
        return reply(500, { error: "Não foi possível concluir a operação." });
    }
});
