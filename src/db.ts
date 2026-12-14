// No authentication: all public app reads and writes use the publishable key.
import { createClient } from "@supabase/supabase-js";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseKey) {
  throw new Error("Missing VITE_SUPABASE_URL or VITE_SUPABASE_PUBLISHABLE_KEY in .env.local");
}

const db = createClient(supabaseUrl, supabaseKey);
const PROPERTY_ID = "00000000-0000-0000-0000-000000000001";

const LEASE = {
  start: "start_date", end: "end_date", rent: "rent", l_internet: "internet",
  l_manager: "manager_fee", l_electric: "electricity_advance", l_gasadv: "gas_advance",
  depo: "deposit", notice: "notice_months", petDesc: "pet_details",
  docs_contract: "contract_url", p_elec: "electricity_price", p_elecfix: "electricity_fixed",
  p_gas: "gas_price", p_gasfix: "gas_fixed", p_conv: "gas_kwh_per_m3",
  paid_adv: "advances_paid_override", out_reason: "termination_reason",
};

const TENANT = {
  name: "full_name", nat: "nationality", idNo: "id_number", street: "street",
  city: "city", zip: "zip", phone: "phone", email: "email", iban: "iban",
  docs: "document_url",
};

const PROTOCOL = {
  elec: "electricity_kwh", gas: "gas_m3", water_c: "cold_water_m3",
  water_h: "hot_water_m3", notes: "notes", media: "photos_url",
};

const NUMERIC_ZERO = ["rent", "l_internet", "l_manager", "l_electric", "l_gasadv", "depo"];

function check<T>({ data, error }: { data: T; error: { message: string } | null }) {
  if (error) throw new Error(error.message);
  return data;
}

const text = (value: unknown) => (value === null || value === undefined ? "" : String(value));
const orNull = (value: unknown) => (value === "" || value === undefined ? null : value);

export async function loadLeases(): Promise<any[]> {
  const rows = check(await db.from("leases").select("*, lease_tenants(is_main, tenants(*)), protocols(*)").order("start_date", { ascending: false })) as any[];

  return rows.map(row => {
    const lease: any = {
      id: row.id,
      status: row.status === "closed" ? "Closed" : "Active",
      pets_select: row.pets_allowed ? "yes" : "no",
      util: text(row.services_total ?? 0),
    };

    for (const [key, column] of Object.entries(LEASE)) {
      if (row[column] !== null && row[column] !== undefined) lease[key] = text(row[column]);
    }

    lease.tenants = (row.lease_tenants ?? [])
      .sort((a: any, b: any) => Number(b.is_main) - Number(a.is_main))
      .map((link: any) => Object.fromEntries(
        Object.entries(TENANT).map(([key, column]) => [key, text(link.tenants?.[column])]),
      ));

    if (!lease.tenants.length) lease.tenants = [{
      name: "", nat: "Slovakia", idNo: "", street: "", city: "", zip: "",
      phone: "", email: "", docs: "", iban: "",
    }];

    for (const protocol of row.protocols ?? []) {
      const prefix = protocol.kind === "move_in" ? "in" : "out";
      for (const [key, column] of Object.entries(PROTOCOL)) {
        lease[`${prefix}_${key}`] = text(protocol[column]);
      }
      if (prefix === "out") {
        lease.out_date = text(protocol.protocol_date);
        lease.out_damages = text(protocol.deposit_deductions);
        lease.out_deposit = (Number(row.deposit ?? 0) - Number(protocol.deposit_deductions ?? 0)).toFixed(2);
      }
    }

    return lease;
  });
}

async function tenantIds(leaseId: string): Promise<string[]> {
  const links = check(await db.from("lease_tenants").select("tenant_id").eq("lease_id", leaseId)) as any[];
  return (links ?? []).map(link => link.tenant_id);
}

async function deleteOrphanTenants(ids: string[]) {
  if (!ids.length) return;

  const links = check(await db.from("lease_tenants").select("tenant_id").in("tenant_id", ids)) as any[];
  const usedIds = new Set((links ?? []).map(link => link.tenant_id));
  const orphanIds = ids.filter(id => !usedIds.has(id));

  if (orphanIds.length) {
    check(await db.from("tenants").delete().in("id", orphanIds));
  }
}

export async function saveLease(lease: any) {
  const row: any = {
    id: lease.id,
    status: lease.status.toLowerCase(),
    pets_allowed: lease.pets_select === "yes",
  };

  for (const [key, column] of Object.entries(LEASE)) {
    row[column] = NUMERIC_ZERO.includes(key) ? Number(lease[key] || 0) : orNull(lease[key]);
  }

  for (const key of ["rent", "l_internet", "l_manager", "l_electric", "l_gasadv", "depo", "notice"]) {
    if (row[LEASE[key as keyof typeof LEASE]] === "") row[LEASE[key as keyof typeof LEASE]] = null;
  }

  check(await db.from("leases").upsert(row));

  const oldLinks = check(await db.from("lease_tenants")
    .select("tenant_id,is_main")
    .eq("lease_id", lease.id)) as any[];
  const oldTenantIds = (oldLinks ?? [])
    .sort((a, b) => Number(b.is_main) - Number(a.is_main))
    .map(link => link.tenant_id);

  const people = lease.tenants.map((tenant: any, index: number) => ({
    id: oldTenantIds[index] || crypto.randomUUID(),
    ...Object.fromEntries(Object.entries(TENANT).map(([key, column]) => [column, orNull(tenant[key])])),
  }));

  if (people.length) check(await db.from("tenants").upsert(people));
  check(await db.from("lease_tenants").delete().eq("lease_id", lease.id));

  if (people.length) {
    check(await db.from("lease_tenants").insert(people.map((person: any, index: number) => ({
      lease_id: lease.id,
      tenant_id: person.id,
      is_main: index === 0,
    }))));
  }

  const retainedTenantIds = new Set(people.map((person: any) => person.id));
  await deleteOrphanTenants(oldTenantIds.filter(id => !retainedTenantIds.has(id)));

  const protocols = (["in", "out"] as const).map(prefix => ({
    lease_id: lease.id,
    kind: prefix === "in" ? "move_in" : "move_out",
    protocol_date: orNull(prefix === "in" ? lease.start : lease.out_date),
    deposit_deductions: prefix === "out" ? Number(lease.out_damages || 0) : 0,
    ...Object.fromEntries(Object.entries(PROTOCOL).map(([key, column]) => [
      column,
      orNull(lease[`${prefix}_${key}`]),
    ])),
  }));

  check(await db.from("protocols").upsert(protocols, { onConflict: "lease_id,kind" }));
}

export async function deleteLease(id: string) {
  const oldTenantIds = await tenantIds(id);
  check(await db.from("leases").delete().eq("id", id));
  await deleteOrphanTenants(oldTenantIds);
}

export async function loadProperty(): Promise<any> {
  const row = check(await db.from("properties").select("features").eq("id", PROPERTY_ID).maybeSingle()) as any;
  return row?.features ?? {};
}

export async function saveProperty(code: string, property: any, fields: unknown[]) {
  check(await db.from("properties").upsert({
    id: PROPERTY_ID,
    property_code: code || null,
    owner: property.owner,
    status: property.status,
    street: property.street,
    building_number: property.number,
    city: property.city,
    zip: property.zip,
    country: property.country,
    features: { property, fields },
  }));
}
