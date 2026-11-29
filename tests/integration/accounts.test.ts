import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";
import { expectOk, newAnonymousUser, newClient } from "./supabaseLocal";

/**
 * Contas com e-mail e senha no Supabase local (Confirm email desligado,
 * senha mínima de 8 em supabase/config.jsonc).
 */

interface Membership {
  campaign: { id: string; invite_code: string };
  member: { id: string };
}

const PASSWORD = "senha-forte-123";

function uniqueEmail(tag: string): string {
  return `${tag}-${crypto.randomUUID().slice(0, 8)}@example.com`;
}

/** Cadastra e devolve o id; falha o teste se o Auth recusar. */
async function signUpOk(client: SupabaseClient, email: string): Promise<string> {
  const { data, error } = await client.auth.signUp({ email, password: PASSWORD });
  if (error || !data.user) {
    throw new Error(`signUp falhou: ${error?.code} ${error?.message}`);
  }
  return data.user.id;
}

async function createCampaign(client: SupabaseClient, name: string): Promise<Membership> {
  return expectOk(
    await client.rpc("create_campaign", {
      p_name: name,
      p_default_unit: "ft",
      p_display_name: "Mestre",
      p_color: "#f59e0b",
    }),
  ) as Membership;
}

describe("cadastro e login com e-mail", () => {
  it("cria a conta e já entra, sem confirmação de e-mail", async () => {
    const client = newClient();
    const email = uniqueEmail("cadastro");
    const { data, error } = await client.auth.signUp({ email, password: PASSWORD });
    expect(error).toBeNull();
    expect(data.session).not.toBeNull();
    expect(data.user?.email).toBe(email);
    expect(data.user?.is_anonymous).toBe(false);

    const other = newClient();
    const login = await other.auth.signInWithPassword({ email, password: PASSWORD });
    expect(login.error).toBeNull();
    expect(login.data.user?.id).toBe(data.user?.id);
  });

  it("recusa senha com menos de 8 caracteres", async () => {
    const { error } = await newClient().auth.signUp({
      email: uniqueEmail("curta"),
      password: "1234567",
    });
    expect(error?.code).toBe("weak_password");
  });

  it("credenciais erradas viram invalid_credentials", async () => {
    const client = newClient();
    const email = uniqueEmail("errada");
    await signUpOk(client, email);
    const { error } = await newClient().auth.signInWithPassword({
      email,
      password: "outra-senha-999",
    });
    expect(error?.code).toBe("invalid_credentials");
  });

  it("e-mail já cadastrado no signUp é recusado", async () => {
    const email = uniqueEmail("dupla");
    await signUpOk(newClient(), email);
    const { error } = await newClient().auth.signUp({ email, password: PASSWORD });
    expect(error?.code).toMatch(/user_already_exists|email_exists/);
  });
});

describe("converter sessão anônima", () => {
  it("updateUser({ email, password }) mantém o user_id, as mesas e o papel", async () => {
    const { client: anon, userId } = await newAnonymousUser();
    const created = await createCampaign(anon, "Mesa Anônima");
    const email = uniqueEmail("convertida");

    const { data, error } = await anon.auth.updateUser({ email, password: PASSWORD });
    expect(error).toBeNull();
    expect(data.user?.id).toBe(userId);
    expect(data.user?.email).toBe(email);
    expect(data.user?.is_anonymous).toBe(false);

    // Outro navegador: entra com e-mail e senha e encontra a mesa como Mestre
    const elsewhere = newClient();
    const login = await elsewhere.auth.signInWithPassword({ email, password: PASSWORD });
    expect(login.error).toBeNull();
    expect(login.data.user?.id).toBe(userId);
    const mine = expectOk(
      await elsewhere.rpc("get_my_membership", { p_campaign_id: created.campaign.id }),
    ) as { member: { role: string } } | null;
    expect(mine?.member.role).toBe("gm");
  });

  it("e-mail de outra conta: a conversão falha e nada é mesclado", async () => {
    const email = uniqueEmail("ocupado");
    await signUpOk(newClient(), email);
    const { client: anon, userId } = await newAnonymousUser();
    const { error } = await anon.auth.updateUser({ email, password: PASSWORD });
    expect(error?.code).toMatch(/email_exists|user_already_exists/);
    const { data } = await anon.auth.getUser();
    expect(data.user?.id).toBe(userId);
    expect(data.user?.is_anonymous).toBe(true);
  });
});

describe("trocar senha", () => {
  it("confirma a senha atual com signInWithPassword e troca com updateUser", async () => {
    const client = newClient();
    const email = uniqueEmail("troca");
    await signUpOk(client, email);

    const check = await client.auth.signInWithPassword({ email, password: PASSWORD });
    expect(check.error).toBeNull();
    const { error } = await client.auth.updateUser({ password: "nova-senha-456" });
    expect(error).toBeNull();

    const oldLogin = await newClient().auth.signInWithPassword({ email, password: PASSWORD });
    expect(oldLogin.error?.code).toBe("invalid_credentials");
    const newLogin = await newClient().auth.signInWithPassword({
      email,
      password: "nova-senha-456",
    });
    expect(newLogin.error).toBeNull();
  });
});

describe("Minhas mesas e privacidade do e-mail", () => {
  let owner: SupabaseClient;
  let ownerId: string;
  let ownerEmail: string;
  let other: SupabaseClient;
  let sharedCampaignId: string;

  beforeAll(async () => {
    owner = newClient();
    ownerEmail = uniqueEmail("dono");
    const signed = await owner.auth.signUp({ email: ownerEmail, password: PASSWORD });
    ownerId = signed.data.user!.id;
    const a = await createCampaign(owner, "Mesa A");
    sharedCampaignId = a.campaign.id;
    await createCampaign(owner, "Mesa B");

    ({ client: other } = await newAnonymousUser());
    await createCampaign(other, "Mesa de Outro");
    expectOk(
      await other.rpc("join_campaign", {
        p_invite_code: a.campaign.invite_code,
        p_display_name: "Visitante",
        p_color: "#10b981",
      }),
    );
  });

  it("lista só as campanhas em que o usuário é membro, com o papel", async () => {
    const rows = expectOk(
      await owner
        .from("campaign_members")
        .select("role, display_name, campaign:campaigns(id, name)")
        .eq("user_id", ownerId),
    ) as unknown as Array<{ role: string; campaign: { name: string } | null }>;
    expect(rows.map((r) => r.campaign?.name).sort()).toEqual(["Mesa A", "Mesa B"]);
    expect(rows.every((r) => r.role === "gm")).toBe(true);
  });

  it("outro membro não encontra o e-mail em campaign_members nem em campaigns", async () => {
    const members = expectOk(
      await other.from("campaign_members").select("*").eq("campaign_id", sharedCampaignId),
    ) as unknown[];
    const campaigns = expectOk(
      await other.from("campaigns").select("*").eq("id", sharedCampaignId),
    ) as unknown[];
    expect(members.length).toBe(2);
    expect(JSON.stringify([members, campaigns])).not.toContain(ownerEmail);
  });
});
