import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";

import * as api from "./db";
type View = "property" | "leases" | "history";
type Tenant = {
  name: string; nat: string; idNo: string; street: string; city: string; zip: string;
  phone: string; email: string; docs: string; iban: string;
};
type Lease = {
  id: string; status: "Active" | "Closed"; tenants: Tenant[];
  start: string; end: string; rent: string; util: string; depo: string; notice: string;
  docs_contract: string; pets_select: string; petDesc: string;
  in_elec: string; in_gas: string; in_water_c: string; in_water_h: string; in_notes: string; in_media: string;
  out_reason: string; out_elec: string; out_gas: string; out_water_c: string; out_water_h: string;
  out_notes: string; out_media: string; out_damages: string; out_deposit: string; out_date: string;
  l_internet: string; l_manager: string; l_electric: string; l_gasadv: string; paid_adv: string;
  p_elec: string; p_elecfix: string; p_gas: string; p_gasfix: string; p_conv: string;
};

const blankTenant = (): Tenant => ({ name: "", nat: "Slovakia", idNo: "", street: "", city: "", zip: "", phone: "", email: "", docs: "", iban: "" });
const blankLease = (): Omit<Lease, "id" | "status" | "tenants"> => ({
  start: "", end: "", rent: "", util: "0.00", depo: "", notice: "1", docs_contract: "", pets_select: "no", petDesc: "",
  in_elec: "", in_gas: "", in_water_c: "", in_water_h: "", in_notes: "", in_media: "",
  out_reason: "Standard Expiration", out_elec: "", out_gas: "", out_water_c: "", out_water_h: "",
  out_notes: "", out_media: "", out_damages: "0", out_deposit: "0.00", out_date: "",
  l_internet: "", l_manager: "", l_electric: "", l_gasadv: "", paid_adv: "",
  p_elec: "0.206", p_elecfix: "9.02", p_gas: "0.07312", p_gasfix: "8.88", p_conv: "10.65",
});

const sampleLease: Lease = {
  id: "sample", status: "Active",
  tenants: [{ name: "Anna Kováčová", nat: "Slovakia", idNo: "SK 941208/1234", street: "Mýtna 18", city: "Bratislava", zip: "811 07", phone: "+421 903 456 781", email: "anna.kovacova@example.com", docs: "https://example.com/id-document", iban: "SK3112000000198742637541" }],
  ...blankLease(), start: "2024-07-01", end: "2025-06-30", rent: "1180", util: "250.00", depo: "2360",
  docs_contract: "https://example.com/lease.pdf", in_elec: "17230", in_gas: "982", in_water_c: "212", in_water_h: "94",
  in_notes: "3 apartment keys and 2 building fobs issued. Existing mark on hallway wall.",
  l_internet: "25", l_manager: "85", l_electric: "85", l_gasadv: "55",
};

const countryCodes = "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW".split(" ");
const regionNames = new Intl.DisplayNames(["en"], { type: "region" });
const countries = countryCodes.map(code => regionNames.of(code) || code).sort();
const num = (value: string | number | undefined) => Number.parseFloat(String(value || 0)) || 0;
const cents = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
const euro = (value: number) => `${value.toFixed(2)} €`;

function validIBAN(raw: string) {
  const value = raw.replace(/\s/g, "").toUpperCase();
  if (!value) return true;
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(value) || (value.startsWith("SK") && value.length !== 24)) return false;
  const digits = (value.slice(4) + value.slice(0, 4)).replace(/[A-Z]/g, character => String(character.charCodeAt(0) - 55));
  return [...digits].reduce((remainder, digit) => (remainder * 10 + Number(digit)) % 97, 0) === 1;
}

function leaseMonths(start: string, end: string) {
  if (!start || !end) return 0;
  const first = new Date(`${start}T00:00:00Z`);
  const last = new Date(`${end}T00:00:00Z`);
  last.setUTCDate(last.getUTCDate() + 1);
  if (!(last > first)) return 0;
  const add = (months: number) => new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + months, Math.min(first.getUTCDate(), new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + months + 1, 0)).getUTCDate())));
  let whole = 0;
  while (add(whole + 1) <= last) whole += 1;
  return whole + (last.getTime() - add(whole).getTime()) / (add(whole + 1).getTime() - add(whole).getTime());
}

function energyBill(lease: Lease | (ReturnType<typeof blankLease> & { start?: string })) {
  const months = leaseMonths(lease.start || "", lease.out_date || lease.end || "");
  if (!months) return { error: "Enter the lease start date and move-out date.", rows: [] as [string, number][], cost: 0, paid: 0, balance: 0 };
  const rows: [string, number][] = [];
  const inputs: [string, string, string, number, number, number][] = [
    ["Electricity", lease.in_elec, lease.out_elec, num(lease.p_elec), num(lease.p_elecfix), 1],
    ["Gas", lease.in_gas, lease.out_gas, num(lease.p_gas), num(lease.p_gasfix), num(lease.p_conv)],
  ];
  for (const [label, start, end, rate, fixed, conversion] of inputs) {
    if (!start && !end) continue;
    if (!start || !end) return { error: `${label}: enter both meter readings.`, rows: [], cost: 0, paid: 0, balance: 0 };
    if (num(end) < num(start)) return { error: `${label}: move-out reading is lower than move-in.`, rows: [], cost: 0, paid: 0, balance: 0 };
    const kwh = (num(end) - num(start)) * conversion;
    rows.push([`${label}: ${kwh.toFixed(1)} kWh × ${rate} €`, cents(kwh * rate)], [`${label} fixed fee · ${months.toFixed(2)} months`, cents(months * fixed)]);
  }
  if (!rows.length) return { error: "Enter the meter readings.", rows: [], cost: 0, paid: 0, balance: 0 };
  const cost = cents(rows.reduce((sum, row) => sum + row[1], 0));
  const paid = lease.paid_adv ? num(lease.paid_adv) : (num(lease.l_electric) + num(lease.l_gasadv)) * months;
  return { error: "", rows, cost, paid, balance: cents(paid - cost) };
}

const iconPaths: Record<string, ReactNode> = {
  building: <><path d="M3 21h18M6 21V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17M9 7h2M13 7h2M9 11h2M13 11h2M9 15h2M13 15h2" /></>,
  users: <><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></>,
  history: <><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5M12 7v5l3 2" /></>,
  plus: <path d="M12 5v14M5 12h14" />, save: <><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2Z" /><path d="M17 21v-8H7v8M7 3v5h8" /></>,
  bolt: <path d="m13 2-9 12h8l-1 8 9-12h-8z" />, key: <><circle cx="8" cy="15" r="4" /><path d="m11 12 8-8M15 8l3 3M17 6l2 2" /></>,
  file: <><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6M8 13h8M8 17h6" /></>,
  check: <path d="m5 12 4 4L19 6" />, x: <path d="m6 6 12 12M18 6 6 18" />, menu: <path d="M4 6h16M4 12h16M4 18h16" />,
  bell: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" /></>,
  more: <><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></>,
  trash: <><path d="M3 6h18M8 6V4h8v2M19 6l-1 15H6L5 6M10 11v6M14 11v6" /></>,
  edit: <><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4z" /></>,
  map: <><path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3z" /><path d="M9 3v15M15 6v15" /></>,
  printer: <><path d="M6 9V3h12v6M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" /><path d="M6 14h12v7H6zM18 12h.01" /></>,
};
function Icon({ name, size = 18 }: { name: string; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{iconPaths[name]}</svg>;
}

function Field({ label, hint, wide, children }: { label: string; hint?: string; wide?: boolean; children: ReactNode }) {
  return <label className={wide ? "field wide" : "field"}><span>{label}{hint && <small title={hint}>?</small>}</span>{children}</label>;
}
function Section({ number, title, action, children }: { number: string; title: string; action?: ReactNode; children: ReactNode }) {
  return <section className="editor-section"><div className="editor-section-title"><span>{number}</span><h2>{title}</h2>{action}</div>{children}</section>;
}

function PropertyProfile({ notify }: { notify: (message: string) => void }) {
  // CHECK: the property profile is saved in the browser and restored
  const [saved, setSaved] = useState<{ property?: object; fields?: (string | boolean)[] }>({});
  const [property, setProperty] = useState(() => ({ ...{ owner: "MJ", status: "leased", street: "Žižkova", number: "12", city: "Bratislava", zip: "811 02", country: "Slovakia", balcony: true, loggia: false, cellar: true, ac: true }, }));
  const formRef = useRef<HTMLFormElement>(null);
  const fields = () => [...formRef.current!.querySelectorAll<HTMLInputElement>("input, select")];
  useEffect(() => { api.loadProperty().then(data => { setSaved(data); setProperty(p => ({ ...p, ...data.property })); }).catch(e => notify(e.message)); }, []);
  useEffect(() => { fields().forEach((el, i) => { const v = saved.fields?.[i]; if (typeof v === "boolean") el.checked = v; else if (v !== undefined && !el.readOnly) el.value = v; }); }, [saved]);
  const set = (key: string, value: string | boolean) => setProperty(current => ({ ...current, [key]: value }));
  const clean = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").substring(0, 4).toUpperCase();
  const propertyId = property.city && property.street && property.owner ? `${clean(property.city)}-${clean(property.street)}-${property.number || "00"}-${property.owner}` : "";
  const mapQuery = encodeURIComponent(`${property.street} ${property.number}, ${property.city}, ${property.country}`);
  return <form ref={formRef} onSubmit={(event) => { event.preventDefault(); api.saveProperty(propertyId, property, fields().map(el => el.type === "checkbox" ? el.checked : el.value)).then(() => notify("Property profile saved successfully")).catch(e => notify(e.message)); }}>
    <div className="page-intro"><div><span className="eyebrow">Asset workspace</span><h1>Technical property profile</h1><p>Identification, asset parameters, amenities and location.</p></div><button className="primary-btn"><Icon name="save" /> Save property</button></div>
    <img src="./bratislava-residence.jpg" alt="Residential building" style={{ width: "100%", height: 280, objectFit: "cover", borderRadius: 16, marginBottom: 20 }} />
    <div className="editor-card">
      <Section number="01" title="Identification & status"><div className="form-grid three">
        <Field label="Property ID" hint="Auto-generated from location and owner"><input value={propertyId} readOnly /></Field>
        <Field label="Asset status"><select value={property.status} onChange={e => set("status", e.target.value)}><option value="vacant">Vacant</option><option value="leased">Leased</option><option value="reserved">Reserved</option><option value="renovation">Under renovation</option></select></Field>
        <Field label="Property owner / entity"><select value={property.owner} onChange={e => set("owner", e.target.value)}><option value="">Select entity…</option><option value="MJ">Martin Jurček</option><option value="KK">Kristián Križanovič</option><option value="JS">Jobteq Solutions, s.r.o.</option></select></Field>
      </div></Section>
      <Section number="02" title="Location details"><div className="form-grid three">
        <Field label="Street name"><input value={property.street} onChange={e => set("street", e.target.value)} required /></Field>
        <Field label="Building / street no."><input value={property.number} onChange={e => set("number", e.target.value)} /></Field>
        <Field label="City"><input value={property.city} onChange={e => set("city", e.target.value)} required /></Field>
        <Field label="ZIP / postal code"><input value={property.zip} onChange={e => set("zip", e.target.value)} required /></Field>
        <Field label="Country"><select value={property.country} onChange={e => set("country", e.target.value)}>{["Slovakia", "Czechia", "UAE", "Albania", "Georgia", "Poland"].map(item => <option key={item}>{item}</option>)}</select></Field>
      </div></Section>
      <Section number="03" title="Unit details & dimensions"><div className="form-grid three">
        <Field label="Property type"><select defaultValue="apartment"><option value="apartment">Apartment</option><option value="house">Single-family home</option><option value="condo">Condo</option><option value="cabin">Cabin / cottage</option></select></Field>
        <Field label="Layout / floor plan"><select defaultValue="3"><option value="1">Studio / 1-room</option><option value="2">1-bedroom (2-room)</option><option value="3">2-bedroom (3-room)</option><option value="4+">3-bedroom+ (4+ rooms)</option></select></Field>
        <Field label="Gross internal area" hint="Interior area excluding balcony and terrace"><div className="suffix-input"><input type="number" step="0.1" defaultValue="74" /><i>m²</i></div></Field>
        <Field label="Heating type"><select><option>Central heating</option><option>Private gas boiler</option><option>Electric heating</option><option>Underfloor heating</option><option>Heat pump</option></select></Field>
        <Field label="Elevator access"><select><option>Yes</option><option>No</option></select></Field>
        <Field label="Parking solution"><select defaultValue="garage"><option value="none">None</option><option value="outdoor">Outdoor space</option><option value="garage">Underground garage space</option><option value="private">Private garage</option></select></Field>
        <Field label="Unit amenities & appurtenances" wide><div className="choice-row">{[["balcony", "Balcony / terrace"], ["loggia", "Loggia"], ["cellar", "Storage / cellar"]].map(([key, label]) => <label className="choice" key={key}><input type="checkbox" checked={property[key as "balcony"] as boolean} onChange={e => set(key, e.target.checked)} /><span><Icon name="check" size={13} /></span>{label}</label>)}</div></Field>
        {property.balcony && <Field label="Balcony area"><div className="suffix-input"><input type="number" step="0.1" defaultValue="8.5" /><i>m²</i></div></Field>}
        {property.loggia && <Field label="Loggia area"><div className="suffix-input"><input type="number" step="0.1" /><i>m²</i></div></Field>}
        {property.cellar && <><Field label="Storage area"><div className="suffix-input"><input type="number" step="0.1" defaultValue="4" /><i>m²</i></div></Field><Field label="Storage ID number"><input defaultValue="K15" /></Field></>}
      </div></Section>
      <Section number="04" title="Appliances & features"><div className="form-grid three">
        <Field label="Cooktop type"><select><option>Induction</option><option>Gas stove</option><option>Ceramic glass</option></select></Field>
        <Field label="Air conditioning"><label className="toggle-line"><input type="checkbox" checked={property.ac} onChange={e => set("ac", e.target.checked)} /><span /> Included</label></Field>
        {property.ac && <Field label="Number of AC units"><input type="number" defaultValue="2" /></Field>}
        <Field label="Included appliances" wide><div className="choice-row">{["Washing machine", "Dryer", "Dishwasher", "Oven", "Microwave", "Refrigerator"].map((item, index) => <label className="choice" key={item}><input type="checkbox" defaultChecked={index !== 1} /><span><Icon name="check" size={13} /></span>{item}</label>)}</div></Field>
      </div></Section>
      <Section number="05" title="Location map"><div className="live-map">{property.city.length > 2 && property.street.length > 2 ? <iframe title="Property location" src={`https://maps.google.com/maps?q=${mapQuery}&t=&z=15&ie=UTF8&iwloc=&output=embed`} /> : <div><Icon name="map" /><span>Enter location details to render the map</span></div>}</div></Section>
    </div>
  </form>;
}

function TenantEditor({ tenant, main, onChange, onRemove }: { tenant: Tenant; main: boolean; onChange: (tenant: Tenant) => void; onRemove: () => void }) {
  const update = (key: keyof Tenant, value: string) => onChange({ ...tenant, [key]: value });
  return <div className="tenant-editor"><div className="tenant-editor-head"><div className={main ? "tenant-number main" : "tenant-number"}>{main ? "M" : "C"}</div><div><strong>{main ? "Main tenant" : "Co-tenant"}</strong><span>{main ? "Primary contracting party" : "Additional contracting party"}</span></div>{!main && <button type="button" className="danger-link" onClick={onRemove}><Icon name="x" /> Remove person</button>}</div>
    <div className="form-grid three">
      <Field label="Full legal name"><input value={tenant.name} onChange={e => update("name", e.target.value)} required /></Field>
      <Field label="Nationality"><select value={tenant.nat} onChange={e => update("nat", e.target.value)}>{countries.map(country => <option key={country}>{country}</option>)}</select></Field>
      <Field label="National ID / passport no."><input value={tenant.idNo} onChange={e => update("idNo", e.target.value)} /></Field>
      <Field label="Permanent residence – street"><input value={tenant.street} onChange={e => update("street", e.target.value)} /></Field>
      <Field label="City"><input value={tenant.city} onChange={e => update("city", e.target.value)} /></Field>
      <Field label="ZIP / postal code"><input value={tenant.zip} onChange={e => update("zip", e.target.value)} /></Field>
      <Field label="Phone number"><input value={tenant.phone} onChange={e => update("phone", e.target.value)} /></Field>
      <Field label="Email address"><input type="email" value={tenant.email} onChange={e => update("email", e.target.value)} /></Field>
      <Field label="ID document link"><input type="url" value={tenant.docs} onChange={e => update("docs", e.target.value)} /></Field>
      <Field label="IBAN" wide><div className={validIBAN(tenant.iban) ? "validated-input" : "validated-input invalid"}><input value={tenant.iban} placeholder="SK31 1200 0000 1987 4263 7541" onChange={e => update("iban", e.target.value.toUpperCase())} />{tenant.iban && <span>{validIBAN(tenant.iban) ? <><Icon name="check" size={13} /> Valid IBAN</> : "Invalid IBAN"}</span>}</div></Field>
    </div>
  </div>;
}

function LeaseEditor({ current, tenants, checkout, setCurrent, setTenants, setCheckout, onSave, onReset, onPrint }: {
  current: ReturnType<typeof blankLease>; tenants: Tenant[]; checkout: boolean;
  setCurrent: (lease: ReturnType<typeof blankLease>) => void; setTenants: (tenants: Tenant[]) => void;
  setCheckout: (value: boolean) => void; onSave: () => void; onReset: () => void;
  onPrint: (type: "handover" | "takeover") => void;
}) {
  const update = (key: keyof ReturnType<typeof blankLease>, value: string) => {
    const next = { ...current, [key]: value };
    if (["l_internet", "l_manager", "l_electric", "l_gasadv"].includes(key)) next.util = (num(next.l_internet) + num(next.l_manager) + num(next.l_electric) + num(next.l_gasadv)).toFixed(2);
    if (key === "depo" || key === "out_damages") next.out_deposit = (num(next.depo) - num(next.out_damages)).toFixed(2);
    setCurrent(next);
  };
  const bill = energyBill(current);
  return <div className="editor-card lease-editor-card">
    <Section number="01" title="Tenant identification & residency" action={<button type="button" className="secondary-btn" onClick={() => setTenants([...tenants, blankTenant()])}><Icon name="plus" /> Add co-tenant</button>}>
      <div className="tenant-stack">{tenants.map((tenant, index) => <TenantEditor key={index} tenant={tenant} main={index === 0} onChange={next => setTenants(tenants.map((item, i) => i === index ? next : item))} onRemove={() => setTenants(tenants.filter((_, i) => i !== index))} />)}</div>
    </Section>
    <Section number="02" title="Lease terms & financials"><div className="form-grid three">
      <Field label="Lease start date"><input type="date" value={current.start} onChange={e => update("start", e.target.value)} required /></Field>
      <Field label="Lease end date" hint="Leave blank for an indefinite contract"><input type="date" value={current.end} onChange={e => update("end", e.target.value)} /></Field>
      <Field label="Base rent"><div className="suffix-input"><input type="number" value={current.rent} onChange={e => update("rent", e.target.value)} /><i>€ / month</i></div></Field>
      <Field label="Internet"><div className="suffix-input"><input type="number" min="0" value={current.l_internet} onChange={e => update("l_internet", e.target.value)} /><i>€ / month</i></div></Field>
      <Field label="Property manager"><div className="suffix-input"><input type="number" min="0" value={current.l_manager} onChange={e => update("l_manager", e.target.value)} /><i>€ / month</i></div></Field>
      <Field label="Electricity advance"><div className="suffix-input"><input type="number" min="0" value={current.l_electric} onChange={e => update("l_electric", e.target.value)} /><i>€ / month</i></div></Field>
      <Field label="Gas advance"><div className="suffix-input"><input type="number" min="0" value={current.l_gasadv} onChange={e => update("l_gasadv", e.target.value)} /><i>€ / month</i></div></Field>
      <Field label="Total energies & services"><div className="suffix-input readonly"><input value={current.util} readOnly /><i>€ / month</i></div></Field>
      <Field label="Security deposit"><div className="suffix-input"><input type="number" value={current.depo} onChange={e => update("depo", e.target.value)} /><i>€</i></div></Field>
      <Field label="Notice period"><select value={current.notice} onChange={e => update("notice", e.target.value)}><option value="1">1 month</option><option value="2">2 months</option><option value="3">3 months</option></select></Field>
      <Field label="Contract document link"><input type="url" value={current.docs_contract} onChange={e => update("docs_contract", e.target.value)} /></Field>
      <Field label="Pet policy"><select value={current.pets_select} onChange={e => update("pets_select", e.target.value)}><option value="no">Not allowed</option><option value="yes">Allowed – specify details</option></select></Field>
      {current.pets_select === "yes" && <Field label="Pet details & breed"><input value={current.petDesc} onChange={e => update("petDesc", e.target.value)} /></Field>}
    </div></Section>
    <Section number="03" title="Move-in handover protocol" action={<button type="button" className="secondary-btn" onClick={() => onPrint("handover")}><Icon name="printer" /> Print handover</button>}><ProtocolFields prefix="in" current={current} update={update} /></Section>
    <Section number="04" title="Move-out handback protocol" action={checkout ? <button type="button" className="secondary-btn" onClick={() => onPrint("takeover")}><Icon name="printer" /> Print takeover & billing</button> : <button type="button" className="secondary-btn warning" onClick={() => setCheckout(true)}><Icon name="key" /> Start move-out</button>}>
      {!checkout ? <div className="locked-protocol"><span><Icon name="key" /></span><div><strong>Move-out protocol is not active</strong><p>Start the process from this lease or from its history record when the tenant is ready to hand back the property.</p></div></div> :
      <><div className="form-grid three">
        <Field label="Reason for termination" wide><select value={current.out_reason} onChange={e => update("out_reason", e.target.value)}><option>Standard Expiration</option><option>Early Termination (Mutual Agreement)</option><option>Early Termination (Notice Given)</option><option>Default / Breach of Contract</option><option>Other (See notes)</option></select></Field>
        <Field label="Move-out date"><input type="date" value={current.out_date} onChange={e => update("out_date", e.target.value)} /></Field>
      </div><ProtocolFields prefix="out" current={current} update={update} />
      <div className="form-grid three protocol-finance">
        <Field label="Deposit deductions" hint="Repairs, cleaning or outstanding arrears"><div className="suffix-input"><input type="number" min="0" value={current.out_damages} onChange={e => update("out_damages", e.target.value)} /><i>€</i></div></Field>
        <Field label="Refundable balance"><div className="suffix-input readonly"><input value={current.out_deposit} readOnly /><i>€</i></div></Field>
      </div></>}
    </Section>
    <Section number="05" title="Smart energy billing & reconciliation"><div className="form-grid three">
      <Field label="Advances actually paid"><div className="suffix-input"><input type="number" min="0" value={current.paid_adv} placeholder="Automatic if blank" onChange={e => update("paid_adv", e.target.value)} /><i>€</i></div></Field>
      <Field label="Electricity price"><div className="suffix-input"><input type="number" value={current.p_elec} onChange={e => update("p_elec", e.target.value)} /><i>€/kWh</i></div></Field>
      <Field label="Electricity fixed fee"><div className="suffix-input"><input type="number" value={current.p_elecfix} onChange={e => update("p_elecfix", e.target.value)} /><i>€/month</i></div></Field>
      <Field label="Gas price"><div className="suffix-input"><input type="number" value={current.p_gas} onChange={e => update("p_gas", e.target.value)} /><i>€/kWh</i></div></Field>
      <Field label="Gas fixed fee"><div className="suffix-input"><input type="number" value={current.p_gasfix} onChange={e => update("p_gasfix", e.target.value)} /><i>€/month</i></div></Field>
      <Field label="Gas conversion"><div className="suffix-input"><input type="number" value={current.p_conv} onChange={e => update("p_conv", e.target.value)} /><i>kWh/m³</i></div></Field>
    </div><BillReceipt bill={bill} /></Section>
    <div className="editor-actions"><button type="button" className="secondary-btn" onClick={onReset}>Cancel / reset</button><button type="button" className="primary-btn" onClick={onSave}><Icon name="save" /> {checkout ? "Save lease & settlement updates" : "Save / activate lease contract"}</button></div>
  </div>;
}

function ProtocolFields({ prefix, current, update }: { prefix: "in" | "out"; current: ReturnType<typeof blankLease>; update: (key: keyof ReturnType<typeof blankLease>, value: string) => void }) {
  const isOut = prefix === "out";
  return <div className="form-grid three">
    <Field label="Electricity reading"><div className="suffix-input"><input type="number" value={current[`${prefix}_elec`]} onChange={e => update(`${prefix}_elec`, e.target.value)} /><i>kWh</i></div></Field>
    <Field label="Gas reading"><div className="suffix-input"><input type="number" value={current[`${prefix}_gas`]} onChange={e => update(`${prefix}_gas`, e.target.value)} /><i>m³</i></div></Field>
    <Field label="Cold water reading"><div className="suffix-input"><input type="number" value={current[`${prefix}_water_c`]} onChange={e => update(`${prefix}_water_c`, e.target.value)} /><i>m³</i></div></Field>
    <Field label="Hot water reading"><div className="suffix-input"><input type="number" value={current[`${prefix}_water_h`]} onChange={e => update(`${prefix}_water_h`, e.target.value)} /><i>m³</i></div></Field>
    <Field label={isOut ? "New damages / post-lease issues" : "Remarks · pre-existing defects and keys"} wide><textarea rows={3} value={current[`${prefix}_notes`]} onChange={e => update(`${prefix}_notes`, e.target.value)} /></Field>
    <Field label={`${isOut ? "Move-out" : "Move-in"} photo documentation link`} wide><input type="url" value={current[`${prefix}_media`]} onChange={e => update(`${prefix}_media`, e.target.value)} /></Field>
  </div>;
}

function BillReceipt({ bill }: { bill: ReturnType<typeof energyBill> }) {
  return <div className={bill.error ? "bill-preview empty" : "bill-preview"}>{bill.error ? <><Icon name="bolt" /><span>{bill.error}</span></> : <><div className="bill-lines">{bill.rows.map(([label, value]) => <div key={label}><span>{label}</span><b>{euro(value)}</b></div>)}<div><span>Actual energy cost</span><b>{euro(bill.cost)}</b></div><div><span>Energy advances paid</span><b>{euro(bill.paid)}</b></div></div><div className={bill.balance >= 0 ? "bill-balance" : "bill-balance negative"}><span>{bill.balance >= 0 ? "Overpayment · refund tenant" : "Underpayment · tenant owes"}</span><strong>{euro(Math.abs(bill.balance))}</strong></div></>}</div>;
}

function ProtocolPreview({ type, lease, tenants, propertyAddress, close }: {
  type: "handover" | "takeover"; lease: ReturnType<typeof blankLease>; tenants: Tenant[];
  propertyAddress: string; close: () => void;
}) {
  const isTakeover = type === "takeover";
  const bill = energyBill(lease);
  const depositRefund = cents(num(lease.depo) - num(lease.out_damages));
  const totalSettlement = bill.error ? null : cents(depositRefund + bill.balance);
  const date = isTakeover ? lease.out_date : lease.start;
  const dateLabel = date ? new Date(`${date}T00:00:00`).toLocaleDateString("en-GB") : "Not specified";
  const meterRows = isTakeover
    ? [["Electricity", lease.in_elec, lease.out_elec, "kWh"], ["Gas", lease.in_gas, lease.out_gas, "m³"], ["Cold water", lease.in_water_c, lease.out_water_c, "m³"], ["Hot water", lease.in_water_h, lease.out_water_h, "m³"]]
    : [["Electricity", lease.in_elec, "kWh"], ["Gas", lease.in_gas, "m³"], ["Cold water", lease.in_water_c, "m³"], ["Hot water", lease.in_water_h, "m³"]];
  return <div className="protocol-preview-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) close(); }}>
    <section className="protocol-preview-dialog" role="dialog" aria-modal="true" aria-label={isTakeover ? "Takeover protocol preview" : "Handover protocol preview"}>
      <div className="protocol-preview-actions"><span>Print preview · A4</span><div><button type="button" className="secondary-btn protocol-preview-close" onClick={close}><Icon name="x" /> Close</button><button type="button" className="primary-btn" onClick={() => window.print()}><Icon name="printer" /> Print / save PDF</button></div></div>
      <article className="protocol-document">
        <header className="protocol-doc-header"><div><span className="eyebrow">REMS · Rental management</span><h1>{isTakeover ? "Takeover Protocol" : "Handover Protocol"}</h1><p>{isTakeover ? "End of lease · property return and final billing" : "Start of lease · property handover"}</p></div><div className="protocol-doc-date"><span>{isTakeover ? "Takeover date" : "Handover date"}</span><strong>{dateLabel}</strong></div></header>
        <section className="protocol-doc-section"><h2>Property & lease</h2><div className="protocol-doc-grid"><DocValue label="Property address" value={propertyAddress || "Not recorded in property profile"} /><DocValue label="Lease term" value={`${lease.start || "Not specified"} to ${lease.end || "Indefinite"}`} /><DocValue label="Monthly rent" value={euro(num(lease.rent))} /><DocValue label="Monthly services & advances" value={euro(num(lease.util))} /></div></section>
        <section className="protocol-doc-section"><h2>Contracting parties</h2><div className="protocol-party-grid">{tenants.map((tenant, index) => <div className="protocol-party" key={`${tenant.name}-${index}`}><span>{index === 0 ? "Main tenant" : "Co-tenant"}</span><strong>{tenant.name || "Name not provided"}</strong><p>{[tenant.street, [tenant.zip, tenant.city].filter(Boolean).join(" ")].filter(Boolean).join(", ") || "Address not provided"}</p><p>{[tenant.email, tenant.phone].filter(Boolean).join(" · ") || "Contact details not provided"}</p></div>)}</div></section>
        <section className="protocol-doc-section"><h2>{isTakeover ? "Final meter readings" : "Meter readings at handover"}</h2><table className="protocol-meter-table"><thead><tr><th>Meter</th>{isTakeover && <th>Move-in</th>}<th>{isTakeover ? "Move-out" : "Reading"}</th>{isTakeover && <th>Consumption</th>}</tr></thead><tbody>{meterRows.map(row => {
          const [label, start, endOrUnit, maybeUnit] = row;
          const end = isTakeover ? endOrUnit : "";
          const unit = isTakeover ? maybeUnit : endOrUnit;
          const delta = isTakeover && start && end ? `${(num(end) - num(start)).toFixed(2)} ${unit}` : "—";
          return <tr key={label}><td>{label}</td>{isTakeover && <td>{start ? `${start} ${unit}` : "—"}</td>}<td>{(isTakeover ? end : start) ? `${isTakeover ? end : start} ${unit}` : "—"}</td>{isTakeover && <td>{delta}</td>}</tr>;
        })}</tbody></table></section>
        <section className="protocol-doc-section"><h2>Condition, keys & remarks</h2><p className="protocol-doc-notes">{(isTakeover ? lease.out_notes : lease.in_notes) || "No remarks recorded."}</p>{(isTakeover ? lease.out_media : lease.in_media) && <p className="protocol-doc-link">Photo documentation: {isTakeover ? lease.out_media : lease.in_media}</p>}{isTakeover && <p className="protocol-doc-reason"><strong>Reason for termination:</strong> {lease.out_reason || "Not specified"}</p>}</section>
        {isTakeover && <section className="protocol-doc-section"><h2>Final billing & deposit settlement</h2><div className="protocol-billing-lines"><div><span>Energy cost</span><strong>{bill.error ? "Not calculated" : euro(bill.cost)}</strong></div><div><span>Energy advances paid</span><strong>{bill.error ? "Not calculated" : euro(bill.paid)}</strong></div><div><span>Energy {bill.balance >= 0 ? "overpayment to tenant" : "underpayment by tenant"}</span><strong>{bill.error ? "—" : `${bill.balance < 0 ? "−" : "+"} ${euro(Math.abs(bill.balance))}`}</strong></div><div><span>Security deposit</span><strong>{euro(num(lease.depo))}</strong></div><div><span>Deposit deductions</span><strong>− {euro(num(lease.out_damages))}</strong></div><div><span>Refundable deposit balance</span><strong>{euro(depositRefund)}</strong></div></div>{bill.error && <p className="protocol-billing-note">Energy reconciliation unavailable: {bill.error}</p>}<div className="protocol-settlement-total"><span>{totalSettlement === null ? "Net settlement pending energy readings" : totalSettlement >= 0 ? "Net amount refundable to tenant" : "Net amount payable by tenant"}</span><strong>{totalSettlement === null ? "—" : euro(Math.abs(totalSettlement))}</strong></div></section>}
        <section className="protocol-signatures"><div><span>Landlord / representative</span><i /></div><div><span>{isTakeover ? "Tenant(s)" : "Tenant(s) receiving the property"}</span><i /></div><p>Signed at ______________________________ on __________________</p></section>
        <footer className="protocol-doc-footer">Prepared from the lease record in REMS · {new Date().toLocaleDateString("en-GB")}</footer>
      </article>
    </section>
  </div>;
}

function DocValue({ label, value }: { label: string; value: string }) {
  return <div className="protocol-doc-value"><span>{label}</span><strong>{value}</strong></div>;
}

function HistoryTable({ leases, onEdit, onMoveOut, onDelete, onSettlement, onSnapshot }: { leases: Lease[]; onEdit: (lease: Lease) => void; onMoveOut: (lease: Lease) => void; onDelete: (lease: Lease) => void; onSettlement: (lease: Lease) => void; onSnapshot: (lease: Lease) => void }) {
  const sorted = [...leases].sort((a, b) => b.start.localeCompare(a.start));
  return <div className="history-card"><div className="history-head"><div><span className="eyebrow">Historical ledger</span><h2>Lease history</h2></div><span>{leases.length} contract{leases.length === 1 ? "" : "s"}</span></div><div className="table-scroll"><table><thead><tr><th>Lease term</th><th>Main tenant</th><th>Rent / services / deposit</th><th>Status</th><th>Management actions</th></tr></thead><tbody>{sorted.map(lease => {
    const expired = lease.status === "Active" && lease.end && new Date().toISOString().slice(0, 10) > lease.end;
    return <tr key={lease.id}><td><strong>{lease.start}</strong><span>to {lease.end || "Indefinite"}</span></td><td><strong>{lease.tenants[0]?.name || "Unknown"}</strong><span>{lease.tenants.length} contracting {lease.tenants.length === 1 ? "person" : "people"}</span></td><td><strong>{euro(num(lease.rent))}</strong><span>{euro(num(lease.util))} / {euro(num(lease.depo))}</span></td><td><span className={`lease-badge ${expired ? "expired" : lease.status.toLowerCase()}`}><i />{expired ? "Expired · pending handover" : lease.status === "Closed" ? lease.out_reason : "Active"}</span></td><td><div className="row-actions">{lease.status === "Active" ? <button onClick={() => onMoveOut(lease)}><Icon name="key" /> Process move-out</button> : <><button onClick={() => onSettlement(lease)}><Icon name="file" /> Settlement</button><button onClick={() => onSnapshot(lease)}><Icon name="file" /> Snapshot</button></>}<button aria-label="Edit" onClick={() => onEdit(lease)}><Icon name="edit" /></button><button className="delete" aria-label="Delete" onClick={() => onDelete(lease)}><Icon name="trash" /></button></div></td></tr>;
  })}</tbody></table></div>{!leases.length && <div className="empty-history"><Icon name="history" /><strong>No lease records yet</strong><span>Create a contract to start the historical ledger.</span></div>}</div>;
}

function Modal({ lease, type, close }: { lease: Lease; type: "settlement" | "snapshot"; close: () => void }) {
  const bill = energyBill(lease);
  const months = leaseMonths(lease.start, lease.out_date || lease.end || new Date().toISOString().slice(0, 10));
  return <div className="modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) close(); }}><div className="system-modal" role="dialog" aria-modal="true"><button className="modal-close" onClick={close}><Icon name="x" /></button>
    {type === "settlement" ? <><span className="eyebrow">Final statement</span><h2>Lease settlement</h2><p className="modal-lead">{lease.tenants[0]?.name} · {lease.start} to {lease.out_date || lease.end || "present"}</p>
      <div className="modal-section"><h3>Utility consumption</h3><div className="snapshot-grid"><Info label="Electricity" value={`${(num(lease.out_elec) - num(lease.in_elec)).toFixed(1)} kWh`} /><Info label="Gas" value={`${(num(lease.out_gas) - num(lease.in_gas)).toFixed(1)} m³`} /><Info label="Cold water" value={`${(num(lease.out_water_c) - num(lease.in_water_c)).toFixed(1)} m³`} /><Info label="Hot water" value={`${(num(lease.out_water_h) - num(lease.in_water_h)).toFixed(1)} m³`} /></div></div>
      <div className="modal-section"><h3>Deposit ledger</h3><div className="modal-row"><span>Original security deposit</span><b>{euro(num(lease.depo))}</b></div><div className="modal-row danger"><span>Deductions · damages / arrears</span><b>− {euro(num(lease.out_damages))}</b></div><div className="modal-total"><span>Refundable deposit balance</span><strong>{euro(num(lease.depo) - num(lease.out_damages))}</strong></div></div>
      <div className="modal-section"><h3>Energy reconciliation</h3><BillReceipt bill={bill} /></div></> :
      <><span className="eyebrow">Historical record</span><h2>Contract snapshot</h2><p className="modal-lead">Complete record retained for {lease.tenants[0]?.name}</p>
      <div className="modal-section"><h3>Contracting parties</h3>{lease.tenants.map((tenant, index) => <div className="snapshot-person" key={index}><b>{index === 0 ? "Main tenant" : "Co-tenant"} · {tenant.name}</b><div className="snapshot-grid"><Info label="Nationality" value={tenant.nat || "—"} /><Info label="ID / passport" value={tenant.idNo || "—"} /><Info label="Residence" value={`${tenant.street || "—"}, ${tenant.city || "—"}`} /><Info label="Contact" value={tenant.email || tenant.phone || "—"} /></div></div>)}</div>
      <div className="modal-section"><h3>Financial parameters</h3><div className="snapshot-grid"><Info label="Lease term" value={`${lease.start} to ${lease.end || "Indefinite"}`} /><Info label="Rent / services" value={`${euro(num(lease.rent))} / ${euro(num(lease.util))}`} /><Info label="Security deposit" value={euro(num(lease.depo))} /><Info label="Notice period" value={`${lease.notice} month${lease.notice === "1" ? "" : "s"}`} /></div></div>
      <div className="modal-section"><h3>Lease totals</h3><div className="snapshot-grid"><Info label="Lease duration" value={`${months.toFixed(2)} months`} /><Info label="Total agreed rent" value={euro(months * num(lease.rent))} /><Info label="Total energy advances" value={euro(lease.paid_adv ? num(lease.paid_adv) : months * (num(lease.l_electric) + num(lease.l_gasadv)))} /></div><small className="snapshot-note">Totals are based on agreed payments, not bank records.</small></div></>}
    <button className="primary-btn full" onClick={close}>Close {type}</button></div></div>;
}
function Info({ label, value }: { label: string; value: string }) { return <div className="snapshot-info"><span>{label}</span><strong>{value}</strong></div>; }

export default function App() {
  const [view, setView] = useState<View>("property");
  const [menu, setMenu] = useState(false);
  const [toast, setToast] = useState("");
  const [leases, setLeases] = useState<Lease[]>([]);
  const refresh = () => api.loadLeases().then(rows => setLeases(rows.map(l => ({ ...blankLease(), ...l })))).catch(e => notify(e.message));
  useEffect(() => { refresh(); }, []);
  useEffect(() => {
    const preventNumberInputWheel = (event: WheelEvent) => {
      if (event.target instanceof HTMLInputElement && event.target.type === "number") event.preventDefault();
    };
    document.addEventListener("wheel", preventNumberInputWheel, { passive: false });
    return () => document.removeEventListener("wheel", preventNumberInputWheel);
  }, []);
  const [current, setCurrent] = useState(blankLease());
  const [tenants, setTenants] = useState<Tenant[]>([blankTenant()]);
  const [editId, setEditId] = useState<string | null>(null);
  const [checkout, setCheckout] = useState(false);
  const [modal, setModal] = useState<{ type: "settlement" | "snapshot"; lease: Lease } | null>(null);
  const [protocolPreview, setProtocolPreview] = useState<"handover" | "takeover" | null>(null);
  const [propertyAddress, setPropertyAddress] = useState("");

  const notify = (message: string) => { setToast(message); window.setTimeout(() => setToast(""), 2600); };
  useEffect(() => {
    api.loadProperty().then(data => {
      const property = data.property;
      if (property) setPropertyAddress([`${property.street || ""} ${property.number || ""}`.trim(), [property.zip, property.city].filter(Boolean).join(" "), property.country].filter(Boolean).join(", "));
    }).catch(() => undefined);
  }, []);
  const reset = () => { setCurrent(blankLease()); setTenants([blankTenant()]); setEditId(null); setCheckout(false); };
  const openLease = (lease: Lease, moveOut = false) => {
    const { id, status, tenants: people, ...fields } = lease;
    setCurrent({ ...blankLease(), ...fields }); setTenants(people); setEditId(id); setCheckout(status === "Closed" || moveOut); setView("leases"); window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const save = async () => {
    if (!tenants[0]?.name.trim() || !current.start) return notify("Main tenant name and lease start date are required");
    if (!tenants.every(tenant => validIBAN(tenant.iban))) return notify("Please correct the invalid IBAN");
    const closed = checkout && Boolean(current.out_elec || num(current.out_damages) > 0 || current.out_notes);
    // CHECK: a lease can only close with a valid move-out date and meter readings
    if (closed) {
      if (!current.out_date || current.out_date < current.start) return notify("Enter a move-out date on or after the start date");
      const hasReadings = current.in_elec || current.in_gas || current.out_elec || current.out_gas;
      const { error } = energyBill(current);
      if (hasReadings && error) return notify(error);
    }
    const record: Lease = { ...current, id: editId || crypto.randomUUID(), status: closed ? "Closed" : "Active", tenants: tenants.map(tenant => ({ ...tenant, iban: tenant.iban.replace(/\s/g, "").toUpperCase() })) };
    try { await api.saveLease(record); } catch (e) { return notify((e as Error).message); }
    await refresh(); notify(editId ? "Lease updated successfully" : "Lease activated successfully");
    if (closed) setModal({ type: "settlement", lease: record });
    reset();
  };
  const changeView = (next: View) => { setView(next); setMenu(false); window.scrollTo({ top: 0, behavior: "smooth" }); };
  const activeCount = leases.filter(lease => lease.status === "Active").length;
  const monthly = leases.filter(lease => lease.status === "Active").reduce((sum, lease) => sum + num(lease.rent) + num(lease.util), 0);

  return <div className="app-shell">
    <aside className={menu ? "sidebar open" : "sidebar"}><div className="brand"><span>R</span><div><strong>REMS</strong><small>Rental management</small></div></div><button className="mobile-close" onClick={() => setMenu(false)}><Icon name="x" /></button>
      <nav><button className={view === "property" ? "active" : ""} onClick={() => changeView("property")}><Icon name="building" /><span>Property profile</span>{view === "property" && <i />}</button><button className={view === "leases" ? "active" : ""} onClick={() => changeView("leases")}><Icon name="users" /><span>Tenants & protocols</span>{view === "leases" && <i />}</button><button className={view === "history" ? "active" : ""} onClick={() => changeView("history")}><Icon name="history" /><span>Contract history</span>{view === "history" && <i />}</button></nav>
      <div className="sidebar-stats"><span>Portfolio status</span><div><b>{activeCount}</b><small>Active leases</small></div><div><b>{euro(monthly)}</b><small>Monthly contracted</small></div></div>
      <div className="account"><div className="avatar small">MH</div><div><strong>Martin Horák</strong><span>Property owner</span></div><Icon name="more" /></div>
    </aside>
    {menu && <button className="backdrop" onClick={() => setMenu(false)} />}
    <div className="main-column"><header className="topbar"><button className="menu-button" onClick={() => setMenu(true)}><Icon name="menu" /></button><div className="breadcrumb"><span>REMS</span><b>{view === "property" ? "Property profile" : view === "leases" ? "Tenants & protocols" : "Contract history"}</b></div><div className="top-actions"><button onClick={() => notify("No new notifications")}><Icon name="bell" /></button><div className="top-avatar">MH</div></div></header>
      <main className="system-main">{view === "property" && <PropertyProfile notify={notify} />}{view === "leases" && <><div className="page-intro"><div><span className="eyebrow">Contract workspace</span><h1>{editId ? "Edit lease contract" : "Tenant & lease ledger"}</h1><p>Contracts, financial terms and complete handover protocols.</p></div><button className="primary-btn" onClick={() => { reset(); notify("New lease form ready"); }}><Icon name="plus" /> New lease contract</button></div><LeaseEditor current={current} tenants={tenants} checkout={checkout} setCurrent={setCurrent} setTenants={setTenants} setCheckout={setCheckout} onSave={save} onReset={reset} onPrint={setProtocolPreview} /></>}
      {view === "history" && <><div className="page-intro"><div><span className="eyebrow">Records & settlements</span><h1>Contract history</h1><p>Manage active contracts and review complete historical records.</p></div><button className="primary-btn" onClick={() => { reset(); changeView("leases"); }}><Icon name="plus" /> New lease contract</button></div><HistoryTable leases={leases} onEdit={lease => openLease(lease)} onMoveOut={lease => openLease(lease, true)} onDelete={lease => { if (window.confirm("Delete this record from history? This action cannot be undone.")) { api.deleteLease(lease.id).then(() => { refresh(); notify("Lease record deleted"); }).catch(e => notify(e.message)); } }} onSettlement={lease => setModal({ type: "settlement", lease })} onSnapshot={lease => setModal({ type: "snapshot", lease })} /></>}</main>
    </div>
    {modal && <Modal {...modal} close={() => setModal(null)} />}{protocolPreview && <ProtocolPreview type={protocolPreview} lease={current} tenants={tenants} propertyAddress={propertyAddress} close={() => setProtocolPreview(null)} />}{toast && <div className="toast"><span><Icon name="check" size={14} /></span>{toast}</div>}
  </div>;
}
