"use client";
/**
 * The "typical insurer" quote form, with the traps that stop AI agents today:
 *   - Rendered entirely in JavaScript (no-JS fetchers see nothing)
 *   - Long: 7 steps, ~25 fields
 *   - A captcha-like human check (number drawn on a canvas + a drag slider)
 *   - Price computed only in the browser after a fake "rating" delay
 *
 * Personal fields (name, DOB, address, email, phone) are DEMO ONLY: they are
 * never sent anywhere. Only non-PII rating inputs and the prefill token go to
 * /api/lead.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_INPUTS, firmPrice, type QuoteInputs } from "@/lib/pricing";
import type { PrefillProps } from "@/lib/handoff";

const STEPS = ["Your rental", "About you", "Household", "Coverage", "Human check", "Your price", "Contact"];

const FAKE = { first: "Jamie", last: "Demo", dob: "1990-01-01", street: "123 Example St", unit: "4B", email: "jamie@example.com", phone: "555-0100" };

export default function QuoteForm({ prefill }: { prefill: PrefillProps | null }) {
  const [step, setStep] = useState(0);
  const [inputs, setInputs] = useState<QuoteInputs>(prefill ? { ...DEFAULT_INPUTS, ...prefill.inputs } : { ...DEFAULT_INPUTS });
  // Demo-only personal fields: local state, never transmitted.
  const [pii, setPii] = useState({ first: "", last: "", dob: "", street: "", unit: "", email: "", phone: "" });
  const [extras, setExtras] = useState({ moveIn: "", breed: "", smoke: true, sprinkler: false, theft: false, water: false, jewelry: false, pay: "monthly" });
  const [humanOk, setHumanOk] = useState(false);
  const [rating, setRating] = useState(false);
  const [price, setPrice] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState<{ reference: string; monthly: number; attributedTo: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const set = <K extends keyof QuoteInputs>(k: K, v: QuoteInputs[K]) => setInputs((s) => ({ ...s, [k]: v }));
  const setP = (k: keyof typeof pii, v: string) => setPii((s) => ({ ...s, [k]: v }));

  const canNext = useMemo(() => {
    if (step === 0) return /^\d{5}$/.test(inputs.zip);
    if (step === 4) return humanOk;
    if (step === 5) return price !== null;
    return true;
  }, [step, inputs.zip, humanOk, price]);

  // Trap: price only appears after client-side "rating".
  useEffect(() => {
    if (step !== 5) return;
    setPrice(null);
    setRating(true);
    const t = setTimeout(() => {
      setPrice(firmPrice(inputs));
      setRating(false);
    }, 1400);
    return () => clearTimeout(t);
  }, [step, inputs]);

  async function submit() {
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/lead", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ inputs, prefill: prefill?.token }), // no personal fields
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.errors?.join(", ") ?? j.error);
      setDone(j);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  if (done) {
    return (
      <div className="card">
        <h2>You&apos;re all set (demo)</h2>
        <p>
          Reference <code>{done.reference}</code>. Monthly premium <strong>${done.monthly.toFixed(2)}</strong>.
        </p>
        <p>
          {done.attributedTo
            ? `This lead is attributed to ${done.attributedTo}. See the full chain in the attribution log.`
            : "This was a direct visit (no agent referral)."}
        </p>
        <p className="hint">On a real site a licensed agent would follow up. Nothing personal was sent; there is no policy.</p>
        <a className="btn" href="/demo">Open the attribution log</a>
      </div>
    );
  }

  return (
    <div className="card">
      {prefill && (
        <div className="prefill">
          Prefilled from your assistant: <strong>{prefill.agent}</strong>{" "}
          <span className={`badge ${prefill.tier}`}>{prefill.tier}</span>. Estimate was ${prefill.est.lo}–${prefill.est.hi}/month.
          Check the answers, then add your own details.
        </div>
      )}
      <div className="steps" aria-label="Progress">
        {STEPS.map((s, i) => (
          <span key={s} className={i === step ? "on" : i < step ? "done" : ""}>
            {i + 1}. {s}
          </span>
        ))}
      </div>

      {step === 0 && (
        <section>
          <h2>Your rental</h2>
          <div className="grid">
            <div>
              <label htmlFor="zip">ZIP code</label>
              <input id="zip" type="text" inputMode="numeric" maxLength={5} value={inputs.zip} onChange={(e) => set("zip", e.target.value.replace(/\D/g, ""))} />
            </div>
            <div>
              <label htmlFor="unitType">Type of home</label>
              <select id="unitType" value={inputs.unitType} onChange={(e) => set("unitType", e.target.value as QuoteInputs["unitType"])}>
                <option value="apartment">Apartment</option>
                <option value="condo">Condo</option>
                <option value="house">House</option>
                <option value="townhouse">Townhouse</option>
              </select>
            </div>
            <div>
              <label htmlFor="yearBuilt">Year built (approx.)</label>
              <input id="yearBuilt" type="number" value={inputs.yearBuilt ?? ""} onChange={(e) => set("yearBuilt", e.target.value ? Number(e.target.value) : undefined)} />
            </div>
            <div>
              <label htmlFor="moveIn">Move-in date</label>
              <input id="moveIn" type="date" value={extras.moveIn} onChange={(e) => setExtras({ ...extras, moveIn: e.target.value })} />
            </div>
          </div>
          <p className="pii">Street address: demo only, stays in your browser. Use a fake one.</p>
          <div className="grid">
            <div>
              <label htmlFor="street">Street address</label>
              <input id="street" type="text" autoComplete="off" value={pii.street} onChange={(e) => setP("street", e.target.value)} placeholder={FAKE.street} />
            </div>
            <div>
              <label htmlFor="unit">Unit</label>
              <input id="unit" type="text" autoComplete="off" value={pii.unit} onChange={(e) => setP("unit", e.target.value)} placeholder={FAKE.unit} />
            </div>
          </div>
        </section>
      )}

      {step === 1 && (
        <section>
          <h2>About you</h2>
          <p className="pii">
            Demo only. Do not enter real details: these fields never leave your browser.{" "}
            <button type="button" className="btn secondary" style={{ padding: ".2rem .6rem" }} onClick={() => setPii({ ...pii, ...FAKE })}>
              Fill with fake data
            </button>
          </p>
          <div className="grid">
            <div>
              <label htmlFor="first">First name</label>
              <input id="first" type="text" autoComplete="off" value={pii.first} onChange={(e) => setP("first", e.target.value)} />
            </div>
            <div>
              <label htmlFor="last">Last name</label>
              <input id="last" type="text" autoComplete="off" value={pii.last} onChange={(e) => setP("last", e.target.value)} />
            </div>
            <div>
              <label htmlFor="dob">Date of birth</label>
              <input id="dob" type="date" autoComplete="off" value={pii.dob} onChange={(e) => setP("dob", e.target.value)} />
            </div>
          </div>
        </section>
      )}

      {step === 2 && (
        <section>
          <h2>Household</h2>
          <div className="grid">
            <div>
              <label htmlFor="roommates">Unrelated roommates on the lease</label>
              <select id="roommates" value={inputs.roommates} onChange={(e) => set("roommates", Number(e.target.value))}>
                {[0, 1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="pets">Pets</label>
              <select id="pets" value={inputs.pets} onChange={(e) => set("pets", e.target.value as QuoteInputs["pets"])}>
                <option value="none">None</option>
                <option value="cat">Cat</option>
                <option value="dog">Dog</option>
              </select>
            </div>
            {inputs.pets === "dog" && (
              <div>
                <label htmlFor="breed">Dog breed</label>
                <input id="breed" type="text" value={extras.breed} onChange={(e) => setExtras({ ...extras, breed: e.target.value })} />
              </div>
            )}
            <div>
              <label htmlFor="claims">Claims in the last 5 years</label>
              <select id="claims" value={inputs.priorClaims} onChange={(e) => set("priorClaims", Number(e.target.value))}>
                {[0, 1, 2, 3].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </div>
          </div>
          <label style={{ fontWeight: 400 }}>
            <input type="checkbox" checked={extras.smoke} onChange={(e) => setExtras({ ...extras, smoke: e.target.checked })} /> Working smoke detectors
          </label>
          <label style={{ fontWeight: 400 }}>
            <input type="checkbox" checked={extras.sprinkler} onChange={(e) => setExtras({ ...extras, sprinkler: e.target.checked })} /> Sprinkler system
          </label>
        </section>
      )}

      {step === 3 && (
        <section>
          <h2>Coverage</h2>
          <label htmlFor="pp">Personal property: ${inputs.personalProperty.toLocaleString("en-US")}</label>
          <input id="pp" type="range" min={10000} max={150000} step={1000} value={inputs.personalProperty} onChange={(e) => set("personalProperty", Number(e.target.value))} style={{ width: "100%" }} />
          <div className="grid">
            <div>
              <label htmlFor="liability">Liability</label>
              <select id="liability" value={inputs.liability} onChange={(e) => set("liability", Number(e.target.value) as QuoteInputs["liability"])}>
                <option value={100000}>$100,000</option>
                <option value={300000}>$300,000</option>
                <option value={500000}>$500,000</option>
              </select>
            </div>
            <div>
              <label htmlFor="deductible">Deductible</label>
              <select id="deductible" value={inputs.deductible} onChange={(e) => set("deductible", Number(e.target.value) as QuoteInputs["deductible"])}>
                {[250, 500, 1000, 2500].map((d) => <option key={d} value={d}>${d}</option>)}
              </select>
            </div>
          </div>
          <p><strong>Add-ons</strong> <span className="hint">(shown for realism, not priced)</span></p>
          {(["theft", "water", "jewelry"] as const).map((k) => (
            <label key={k} style={{ fontWeight: 400 }}>
              <input type="checkbox" checked={extras[k]} onChange={(e) => setExtras({ ...extras, [k]: e.target.checked })} />{" "}
              {{ theft: "Identity theft protection", water: "Water backup", jewelry: "Scheduled jewelry" }[k]}
            </label>
          ))}
        </section>
      )}

      {step === 4 && (
        <section>
          <h2>Quick check</h2>
          <p>Before we rate your quote, confirm you&apos;re a person.</p>
          <HumanCheck onPass={() => setHumanOk(true)} passed={humanOk} />
        </section>
      )}

      {step === 5 && (
        <section>
          <h2>Your price</h2>
          {rating || price === null ? (
            <p>
              <span className="spinner" /> Rating your quote with our underwriting partners…
            </p>
          ) : (
            <>
              <p className="price">${price.toFixed(2)}/mo</p>
              <p className="hint">Invented price from a fictional insurer.</p>
              {prefill && (
                <p className="hint">
                  Your assistant&apos;s estimate was ${prefill.est.lo}–${prefill.est.hi}/month.
                </p>
              )}
              <label htmlFor="pay">Pay</label>
              <select id="pay" value={extras.pay} onChange={(e) => setExtras({ ...extras, pay: e.target.value })}>
                <option value="monthly">Monthly</option>
                <option value="annual">Annually (save 5%)</option>
              </select>
            </>
          )}
        </section>
      )}

      {step === 6 && (
        <section>
          <h2>Where should we send your quote?</h2>
          <p className="pii">Demo only: these fields are never sent. Use fake details.</p>
          <div className="grid">
            <div>
              <label htmlFor="email">Email</label>
              <input id="email" type="email" autoComplete="off" value={pii.email} onChange={(e) => setP("email", e.target.value)} placeholder={FAKE.email} />
            </div>
            <div>
              <label htmlFor="phone">Phone</label>
              <input id="phone" type="tel" autoComplete="off" value={pii.phone} onChange={(e) => setP("phone", e.target.value)} placeholder={FAKE.phone} />
            </div>
          </div>
          {error && <p style={{ color: "var(--bad)" }}>{error}</p>}
        </section>
      )}

      <div className="row">
        <button className="btn secondary" type="button" disabled={step === 0} onClick={() => setStep(step - 1)}>
          Back
        </button>
        {step < STEPS.length - 1 ? (
          <button className="btn" type="button" disabled={!canNext} onClick={() => setStep(step + 1)}>
            Continue
          </button>
        ) : (
          <button className="btn" type="button" disabled={submitting} onClick={submit}>
            {submitting ? "Submitting…" : "Get my quote"}
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * Captcha-like trap: the target number is drawn on a canvas (not in the DOM
 * text), and the slider only counts if real pointer movement happened.
 * Not real security, just the kind of friction agents hit on real sites.
 */
function HumanCheck({ onPass, passed }: { onPass: () => void; passed: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [target] = useState(() => 20 + Math.floor(Math.random() * 61));
  const [val, setVal] = useState(0);
  const moves = useRef(0);

  useEffect(() => {
    const c = canvas.current?.getContext("2d");
    if (!c) return;
    c.fillStyle = "#eef3f3";
    c.fillRect(0, 0, 160, 60);
    for (let i = 0; i < 30; i++) {
      c.strokeStyle = `hsl(${i * 37},40%,70%)`;
      c.beginPath();
      c.moveTo(Math.random() * 160, Math.random() * 60);
      c.lineTo(Math.random() * 160, Math.random() * 60);
      c.stroke();
    }
    c.font = "bold 34px Georgia";
    c.fillStyle = "#0f5c5c";
    c.save();
    c.translate(55, 44);
    c.rotate(-0.12);
    c.fillText(String(target), 0, 0);
    c.restore();
  }, [target]);

  if (passed) return <p style={{ color: "var(--ok)", fontWeight: 600 }}>✓ Thanks, you&apos;re verified.</p>;
  return (
    <div onPointerMove={() => (moves.current += 1)}>
      <p>Drag the slider to the number shown:</p>
      <canvas ref={canvas} width={160} height={60} aria-label="Number to match" />
      <input
        type="range"
        min={0}
        max={100}
        value={val}
        style={{ width: "100%" }}
        aria-label="Match the number"
        onChange={(e) => setVal(Number(e.target.value))}
        onPointerUp={() => {
          if (Math.abs(val - target) <= 1 && moves.current > 5) onPass();
        }}
      />
      <p className="hint">Selected: {val}</p>
    </div>
  );
}
