import { FormEvent, useState } from "react";

const API = (import.meta.env.VITE_API_URL || "https://naijaride-api.onrender.com").replace(/\/$/, "");
type Role = "customer" | "driver" | "haulier";
type User = { fullName: string; phone: string; role: Role; accountStatus: string };
type Mode = "ride" | "haul";

async function api<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(`${API}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "We couldn't complete that request. Please try again.");
  return data as T;
}

function App() {
  const [mode, setMode] = useState<Mode>("ride");
  const [authOpen, setAuthOpen] = useState(false);
  const [role, setRole] = useState<Role>("customer");
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("+234");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"details" | "verify">("details");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [user, setUser] = useState<User | null>(() => {
    try { const raw = localStorage.getItem("naijaride_user"); return raw ? JSON.parse(raw) as User : null; } catch { return null; }
  });
  const [pickup, setPickup] = useState("");
  const [destination, setDestination] = useState("");
  const [vehicle, setVehicle] = useState("Standard car");

  async function requestCode(event: FormEvent) {
    event.preventDefault(); setError(""); setNotice("");
    const normalized = phone.replace(/[\s()-]/g, "");
    if (!/^\+234[789][01]\d{8}$/.test(normalized)) { setError("Enter a valid Nigerian mobile number, e.g. +2348012345678."); return; }
    setBusy(true);
    try {
      await api("/v1/auth/otp/request", { phone: normalized, fullName: fullName.trim(), role });
      setPhone(normalized); setStep("verify"); setNotice("Your 6-digit verification code has been sent.");
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to send your code."); }
    finally { setBusy(false); }
  }

  async function verifyCode(event: FormEvent) {
    event.preventDefault(); setError(""); setNotice(""); setBusy(true);
    try {
      const result = await api<{accessToken:string;user:{fullName:string;phone:string;role:Role;accountStatus:string}}>("/v1/auth/otp/verify", { phone, code });
      const profile = result.user;
      localStorage.setItem("naijaride_token", result.accessToken);
      localStorage.setItem("naijaride_user", JSON.stringify(profile));
      setUser(profile); setAuthOpen(false); setCode(""); setNotice(`Welcome, ${profile.fullName.split(" ")[0]}.`);
    } catch (e) { setError(e instanceof Error ? e.message : "That code could not be verified."); }
    finally { setBusy(false); }
  }

  function signOut() {
    localStorage.removeItem("naijaride_token"); localStorage.removeItem("naijaride_user");
    setUser(null); setNotice("You have been signed out.");
  }

  function openAuth(nextRole: Role = "customer") {
    setRole(nextRole); setStep("details"); setError(""); setNotice(""); setAuthOpen(true);
  }

  function submitTrip(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (!user) { openAuth("customer"); setError("Sign in to continue with your request."); return; }
    setNotice("Your account is ready. Live location search, route pricing and dispatch will be enabled in the next platform release.");
  }

  return <div className="app-shell">
    <header className="topbar">
      <a className="brand" href="#" aria-label="NaijaRide home"><span className="brand-mark">N</span><span>Naija<span className="brand-accent">Ride</span></span></a>
      <nav className="desktop-nav" aria-label="Main navigation">
        <a href="#how">How it works</a><a href="#services">Services</a><a href="#safety">Safety</a>
      </nav>
      <div className="top-actions">
        {user ? <div className="account-chip"><span className="online-dot"/><span>{user.fullName.split(" ")[0]}</span><button onClick={signOut}>Sign out</button></div> : <><button className="text-button" onClick={() => openAuth()}>Sign in</button><button className="button button-small" onClick={() => openAuth()}>Get started <span>↗</span></button></>}
      </div>
    </header>

    <main>
      <section className="hero">
        <div className="hero-copy">
          <div className="eyebrow"><span className="eyebrow-line"/> BUILT FOR THE WAY NIGERIA MOVES</div>
          <h1>Every journey.<br/><span>One better way.</span></h1>
          <p className="hero-lede">Reliable rides for your day. Dependable haulage for your business. Move with confidence, wherever Nigeria takes you.</p>
          <div className="hero-points"><span><i>✓</i> Local-first experience</span><span><i>✓</i> Clear trip details</span><span><i>✓</i> People-led support</span></div>
          <div className="hero-foot"><div className="avatar-stack"><b>NR</b><b>NG</b><b>+</b></div><span>Made for everyday movement<br/><strong>Across Nigeria</strong></span></div>
        </div>
        <div className="booking-wrap" id="services">
          <div className="booking-card">
            <div className="booking-heading"><div><span className="mini-label">LET'S GET YOU MOVING</span><h2>Where to?</h2></div><span className="live-pill"><i/> NIGERIA</span></div>
            <div className="mode-switch" role="tablist" aria-label="Choose a service">
              <button role="tab" aria-selected={mode === "ride"} className={mode === "ride" ? "selected" : ""} onClick={() => setMode("ride")}><span>↗</span> Ride</button>
              <button role="tab" aria-selected={mode === "haul"} className={mode === "haul" ? "selected" : ""} onClick={() => setMode("haul")}><span>▣</span> Send a load</button>
            </div>
            <form onSubmit={submitTrip}>
              <label className="field-label" htmlFor="pickup">{mode === "ride" ? "PICKUP LOCATION" : "PICKUP / COLLECTION"} </label>
              <div className="location-field"><span className="pin pin-green"/><input id="pickup" value={pickup} onChange={e=>setPickup(e.target.value)} placeholder="Enter pickup area or address" required minLength={3}/></div>
              <div className="route-connector"><span/></div>
              <label className="field-label" htmlFor="destination">{mode === "ride" ? "YOUR DESTINATION" : "DELIVERY ADDRESS"}</label>
              <div className="location-field"><span className="pin pin-blue"/><input id="destination" value={destination} onChange={e=>setDestination(e.target.value)} placeholder="Where are you going?" required minLength={3}/></div>
              {mode === "haul" ? <><label className="field-label vehicle-label" htmlFor="vehicle">VEHICLE / LOAD TYPE</label><select id="vehicle" value={vehicle} onChange={e=>setVehicle(e.target.value)}><option>Standard car</option><option>Bike / dispatch</option><option>Small van</option><option>Pickup truck</option><option>3-ton truck</option><option>Heavy-duty truck</option></select></> : <div className="service-note"><span>✦</span> Choose your route to get started</div>}
              <button className="button button-wide" type="submit">{mode === "ride" ? "Continue to ride" : "Continue to haul"} <span>→</span></button>
            </form>
            <p className="booking-caption">No charge to get started <span>·</span> Prices shown before confirmation</p>
          </div>
          <div className="hero-card-note"><span className="shield">✓</span><span><strong>Your journey, your control</strong><small>Clear information at every step.</small></span><span className="note-arrow">↗</span></div>
        </div>
        <div className="hero-orb orb-one"/><div className="hero-orb orb-two"/>
      </section>

      <section className="trust-strip" id="safety">
        <div><strong>01</strong><span>Designed around<br/>Nigerian cities</span></div><div><strong>02</strong><span>Ride and haulage<br/>in one platform</span></div><div><strong>03</strong><span>Safety-first<br/>journey experience</span></div><div><strong>04</strong><span>Transparent<br/>trip information</span></div>
      </section>

      <section className="services-section" id="how">
        <div className="section-intro"><span className="mini-label">ONE PLATFORM. MORE POSSIBILITIES.</span><h2>Whatever you need to move,<br/><span>we're moving with you.</span></h2><p>From getting across town to moving goods across states, NaijaRide brings everyday transport and logistics together.</p></div>
        <div className="service-grid">
          <article className="service-card ride-card"><div className="service-icon">↗</div><span className="card-index">01 / PERSONAL MOBILITY</span><h3>Your city.<br/>Your own pace.</h3><p>Get where you need to be with a ride experience designed for your everyday plans.</p><button onClick={()=>{setMode("ride");window.scrollTo({top:0,behavior:"smooth"});}}>Explore rides <span>→</span></button><div className="abstract-road"><i/><i/><i/></div></article>
          <article className="service-card haul-card"><div className="service-icon">▣</div><span className="card-index">02 / BUSINESS & LOGISTICS</span><h3>Move more.<br/>Worry less.</h3><p>Find the right vehicle for your cargo, from local deliveries to longer-distance haulage.</p><button onClick={()=>{setMode("haul");window.scrollTo({top:0,behavior:"smooth"});}}>Explore haulage <span>→</span></button><div className="abstract-boxes"><i/><i/><i/></div></article>
        </div>
      </section>
      <section className="closing-cta"><div><span className="mini-label">YOUR NEXT MOVE STARTS HERE</span><h2>Let's get moving.</h2><p>Create your account and be ready for the next release of NaijaRide services.</p></div><button className="button" onClick={()=>openAuth()}>Create your account <span>↗</span></button></section>
    </main>
    <footer><a className="brand footer-brand" href="#"><span className="brand-mark">N</span><span>Naija<span className="brand-accent">Ride</span></span></a><span>© {new Date().getFullYear()} NaijaRide Technologies</span><span>Built for Nigeria <b>●</b></span></footer>

    {(notice || error) && !authOpen && <div className={error ? "toast toast-error" : "toast"} role="status"><span>{error || notice}</span><button onClick={()=>{setError("");setNotice("");}}>×</button></div>}
    {authOpen && <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setAuthOpen(false);}}><section className="auth-modal" role="dialog" aria-modal="true" aria-labelledby="auth-title">
      <button className="modal-close" onClick={()=>setAuthOpen(false)} aria-label="Close">×</button>
      <a className="brand modal-brand" href="#"><span className="brand-mark">N</span><span>Naija<span className="brand-accent">Ride</span></span></a>
      <span className="mini-label">{step === "details" ? "GET STARTED WITH NAIJARIDE" : "PHONE VERIFICATION"}</span>
      <h2 id="auth-title">{step === "details" ? "Your journey starts here." : "Enter your code."}</h2>
      <p>{step === "details" ? "Create your account with your Nigerian phone number." : `We sent a 6-digit code to ${phone}. It expires in 5 minutes.`}</p>
      {error && <div className="form-error" role="alert">{error}</div>}
      {notice && <div className="form-success" role="status">{notice}</div>}
      {step === "details" ? <form onSubmit={requestCode}>
        <label htmlFor="fullName">Full name</label><input id="fullName" value={fullName} onChange={e=>setFullName(e.target.value)} placeholder="Enter your full name" required minLength={2}/>
        <label htmlFor="phone">Mobile number</label><input id="phone" value={phone} onChange={e=>setPhone(e.target.value)} placeholder="+234 801 234 5678" inputMode="tel" required/>
        <label htmlFor="role">I want to join as</label><select id="role" value={role} onChange={e=>setRole(e.target.value as Role)}><option value="customer">Passenger / customer</option><option value="driver">Driver</option><option value="haulier">Haulier / logistics partner</option></select>
        <button className="button button-wide" disabled={busy}>{busy ? "Sending code…" : "Send verification code"} <span>→</span></button>
      </form> : <form onSubmit={verifyCode}>
        <label htmlFor="otp">6-digit verification code</label><input id="otp" value={code} onChange={e=>setCode(e.target.value.replace(/\D/g,"").slice(0,6))} placeholder="000000" inputMode="numeric" autoComplete="one-time-code" required minLength={6} maxLength={6}/>
        <button className="button button-wide" disabled={busy || code.length!==6}>{busy ? "Verifying…" : "Verify and continue"} <span>→</span></button>
        <button type="button" className="resend-button" onClick={()=>{setStep("details");setCode("");setError("");setNotice("");}}>Change number / resend code</button>
      </form>}
      <div className="auth-legal">By continuing, you agree to use NaijaRide responsibly. Your phone number is used for account verification.</div>
    </section></div>}
  </div>;
}

export default App;
