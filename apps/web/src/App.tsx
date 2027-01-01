import { FormEvent, useCallback, useEffect, useState } from "react";

const API = (import.meta.env.VITE_API_URL || "https://naijaride-api.onrender.com").replace(/\/$/, "");
const DEV_AUTH_BYPASS = import.meta.env.VITE_NAIJARIDE_DEV_AUTH_BYPASS === "true";
type Role = "customer" | "driver" | "haulier";
type User = { id?: string; fullName: string; phone: string; role: Role; accountStatus: string };
type Mode = "ride" | "haul";
type ServiceRequest = {
  id: string; service_type: Mode; status: string; pickup_label: string; destination_label: string;
  vehicle_category?: string | null; scheduled_at?: string | null; created_at?: string;
};
type GeoPoint = { lat: number; lon: number; display_name: string };
type Vehicle = { id:string; category:string; registration_number:string; make:string; model:string; colour:string; manufacture_year:number; verification_status:string; review_note?:string|null };

async function api<T>(path: string, options: { method?: string; body?: unknown; token?: string } = {}): Promise<T> {
  const response = await fetch(`${API}${path}`, {
    method: options.method || (options.body === undefined ? "GET" : "POST"),
    headers: {
      ...(options.body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {})
    },
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "We couldn't complete that request. Please try again.");
  return data as T;
}

const wait = (ms: number) => new Promise(resolve => window.setTimeout(resolve, ms));
async function geocode(address: string): Promise<GeoPoint> {
  const response = await api<{ results: GeoPoint[] }>(`/v1/locations/search?q=${encodeURIComponent(address)}`);
  if (!response.results.length) throw new Error(`We couldn't find “${address}”. Add a nearby landmark or more detail.`);
  return response.results[0];
}

type LocationSuggestion = GeoPoint;
function LocationPicker({ id, value, onChange, onSelect, placeholder, pinClass }: { id:string; value:string; onChange:(value:string)=>void; onSelect:(point:GeoPoint)=>void; placeholder:string; pinClass:string }) {
  const [items,setItems]=useState<LocationSuggestion[]>([]); const [loading,setLoading]=useState(false); const [open,setOpen]=useState(false);
  useEffect(()=>{ const query=value.trim(); if(query.length<3){setItems([]);setOpen(false);return;} let active=true; const timer=window.setTimeout(async()=>{setLoading(true);try{const result=await api<{results:LocationSuggestion[]}>("/v1/locations/search?q="+encodeURIComponent(query));if(active){setItems(result.results);setOpen(true);}}catch{if(active){setItems([]);setOpen(false);}}finally{if(active)setLoading(false);}},450);return()=>{active=false;window.clearTimeout(timer);};},[value]);
  return <div className="location-picker"><div className="location-field"><span className={"pin "+pinClass}/><input id={id} value={value} onChange={e=>onChange(e.target.value)} onFocus={()=>{if(items.length)setOpen(true);}} onBlur={()=>window.setTimeout(()=>setOpen(false),160)} placeholder={placeholder} required minLength={3} autoComplete="off" aria-autocomplete="list" aria-expanded={open}/>{loading&&<span className="location-loading">Searching…</span>}</div>{open&&items.length>0&&<div className="location-suggestions" role="listbox">{items.map((item,index)=><button type="button" key={item.lat+":"+item.lon+":"+index} role="option" onMouseDown={e=>e.preventDefault()} onClick={()=>{onChange(item.display_name);onSelect(item);setOpen(false);}}><span className="suggestion-pin">⌖</span><span>{item.display_name}</span></button>)}</div>}{open&&!loading&&items.length===0&&<div className="location-no-results">No exact match. Try adding a street, estate, area or nearby landmark.</div>}</div>;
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
  const [token, setToken] = useState(() => localStorage.getItem("naijaride_token") || "");
  const [pickup, setPickup] = useState("");
  const [destination, setDestination] = useState("");
  const [mapPreview, setMapPreview] = useState("");
  const [vehicle, setVehicle] = useState("Standard car");
  const [requests, setRequests] = useState<ServiceRequest[]>([]);
  const [jobs, setJobs] = useState<ServiceRequest[]>([]);
  const [panelBusy, setPanelBusy] = useState(false);
  const [vehicles,setVehicles]=useState<Vehicle[]>([]);
  const [vehicleForm,setVehicleForm]=useState({category:"sedan",registrationNumber:"",make:"",model:"",colour:"",manufactureYear:String(new Date().getFullYear()),capacityKg:"",driverLicenseNumber:"",insurancePolicyNumber:""});

  const loadCustomerRequests = useCallback(async () => {
    if (!token || user?.role !== "customer") return;
    try {
      const result = await api<{requests: ServiceRequest[]}>("/v1/requests", { token });
      setRequests(result.requests);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not load your trips."); }
  }, [token, user?.role]);

  const loadVehicles = useCallback(async () => {
    if(!token||!user||(user.role!=="driver"&&user.role!=="haulier"))return;
    try{const result=await api<{vehicles:Vehicle[]}>("/v1/vehicles/me",{token});setVehicles(result.vehicles);}
    catch(e){setError(e instanceof Error?e.message:"Could not load your vehicle details.");}
  },[token,user]);
  const loadJobs = useCallback(async () => {
    if (!token || !user || (user.role !== "driver" && user.role !== "haulier")) return;
    setPanelBusy(true);
    try {
      const result = await api<{requests: ServiceRequest[]}>("/v1/requests/available", { token });
      setJobs(result.requests);
      setError("");
    } catch (e) {
      setJobs([]);
      setError(e instanceof Error ? e.message : "Could not load available jobs.");
    } finally { setPanelBusy(false); }
  }, [token, user]);

  useEffect(() => { void loadCustomerRequests(); }, [loadCustomerRequests]);
  useEffect(() => { void loadJobs(); }, [loadJobs]);
  useEffect(() => { void loadVehicles(); }, [loadVehicles]);

  async function requestCode(event: FormEvent) {
    event.preventDefault(); setError(""); setNotice("");
    const entered = phone.trim().replace(/[\s()-]/g, "");
    let national = entered.startsWith("+234") ? entered.slice(4) : entered.startsWith("234") ? entered.slice(3) : entered;
    if (national.startsWith("0")) national = national.slice(1);
    if (national.startsWith("234")) national = national.slice(3);
    const normalized = "+234" + national;
    if (!/^\+234[789]\d{9}$/.test(normalized)) { setError("Enter a valid Nigerian mobile number, e.g. +2348012345678."); return; }
    setBusy(true);
    try {
      if (DEV_AUTH_BYPASS) {
        const result = await api<{accessToken:string;user:User}>("/v1/auth/dev/session", { body: { phone: normalized, fullName: fullName.trim(), role } });
        localStorage.setItem("naijaride_token", result.accessToken);
        localStorage.setItem("naijaride_user", JSON.stringify(result.user));
        setToken(result.accessToken); setUser(result.user); setAuthOpen(false);
        setNotice(result.user.accountStatus === "active" ? `Development session ready for ${result.user.fullName.split(" ")[0]}.` : "Development partner account created; vehicle approval is still required.");
      } else {
        await api("/v1/auth/otp/request", { body: { phone: normalized, fullName: fullName.trim(), role } });
        setPhone(normalized); setStep("verify"); setNotice("Your 6-digit verification code has been sent.");
      }
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to start your session."); }
    finally { setBusy(false); }
  }

  async function verifyCode(event: FormEvent) {
    event.preventDefault(); setError(""); setNotice(""); setBusy(true);
    try {
      const result = await api<{accessToken:string;user:User}>("/v1/auth/otp/verify", { body: { phone, code } });
      localStorage.setItem("naijaride_token", result.accessToken);
      localStorage.setItem("naijaride_user", JSON.stringify(result.user));
      setToken(result.accessToken); setUser(result.user); setAuthOpen(false); setCode("");
      setNotice(result.user.accountStatus === "active" ? `Welcome, ${result.user.fullName.split(" ")[0]}.` : "Your partner account is awaiting operations approval.");
    } catch (e) { setError(e instanceof Error ? e.message : "That code could not be verified."); }
    finally { setBusy(false); }
  }

  function signOut() {
    localStorage.removeItem("naijaride_token"); localStorage.removeItem("naijaride_user");
    setToken(""); setUser(null); setRequests([]); setJobs([]); setNotice("You have been signed out.");
  }

  function openAuth(nextRole: Role = "customer") {
    setRole(nextRole); setStep("details"); setError(""); setNotice(""); setAuthOpen(true);
  }

  async function submitTrip(event: FormEvent) {
    event.preventDefault(); setError(""); setNotice("");
    if (!user || !token) { openAuth("customer"); setError("Sign in as a passenger to request a ride or haulage."); return; }
    if (user.role !== "customer") { setError("Only passenger/customer accounts can create service requests."); return; }
    setBusy(true); setNotice("Finding your pickup and destination on the map…");
    try {
      const pickupPoint = await geocode(pickup.trim());
      await wait(1100);
      const destinationPoint = await geocode(destination.trim());
      const result = await api<{request: ServiceRequest}>("/v1/requests", {
        token, body: {
          service: mode, pickupLabel: pickup.trim(), destinationLabel: destination.trim(),
          pickupLat: pickupPoint.lat, pickupLng: pickupPoint.lon,
          destinationLat: destinationPoint.lat, destinationLng: destinationPoint.lon,
          ...(mode === "haul" ? { vehicleCategory: vehicle } : {})
        }
      });
      setNotice(`${mode === "ride" ? "Ride" : "Haulage"} request created. Reference: ${result.request.id.slice(0, 8).toUpperCase()}. Waiting for a service partner.`);
      setPickup(""); setDestination(""); await loadCustomerRequests();
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to create your request."); setNotice(""); }
    finally { setBusy(false); }
  }

  async function submitVehicle(event:FormEvent){
    event.preventDefault();if(!token)return;setBusy(true);setError("");setNotice("");
    try{
      await api("/v1/vehicles",{token,body:{category:vehicleForm.category,registrationNumber:vehicleForm.registrationNumber,make:vehicleForm.make,model:vehicleForm.model,colour:vehicleForm.colour,manufactureYear:Number(vehicleForm.manufactureYear),...(vehicleForm.capacityKg?{capacityKg:Number(vehicleForm.capacityKg)}:{}),...(vehicleForm.driverLicenseNumber?{driverLicenseNumber:vehicleForm.driverLicenseNumber}:{}),...(vehicleForm.insurancePolicyNumber?{insurancePolicyNumber:vehicleForm.insurancePolicyNumber}:{})}});
      setNotice("Vehicle submitted for operations review. Job access unlocks after approval.");await loadVehicles();
    }catch(e){setError(e instanceof Error?e.message:"Could not submit vehicle details.");}
    finally{setBusy(false);}
  }

  async function acceptJob(id: string) {
    if (!token) return;
    setPanelBusy(true); setError("");
    try {
      await api(`/v1/requests/${id}/accept`, { token, body: {} });
      setNotice("Job accepted. You can now update its trip status.");
      await loadJobs();
    } catch (e) { setError(e instanceof Error ? e.message : "Could not accept this job."); }
    finally { setPanelBusy(false); }
  }

  async function updateJob(id: string, status: "arriving" | "in_progress" | "completed") {
    if (!token) return;
    setPanelBusy(true); setError("");
    try {
      await api(`/v1/requests/${id}/status`, { method: "PATCH", token, body: { status } });
      setNotice(`Trip status updated: ${status.replace("_", " ")}.`);
      await loadJobs();
    } catch (e) { setError(e instanceof Error ? e.message : "Could not update trip status."); }
    finally { setPanelBusy(false); }
  }

  return <div className="app-shell">
    <header className="topbar">
      <a className="brand" href="#" aria-label="NaijaRide home"><span className="brand-mark">N</span><span>Naija<span className="brand-accent">Ride</span></span></a>
      <nav className="desktop-nav" aria-label="Main navigation"><a href="#how">How it works</a><a href="#services">Services</a><a href="#safety">Safety</a></nav>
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
            {mapPreview && <div className="map-preview"><div className="map-preview-label">LOCATION PREVIEW <a href={"https://www.google.com/maps/search/?api=1&query="+encodeURIComponent(mapPreview)} target="_blank" rel="noreferrer">Open Google Maps ↗</a></div><iframe title="Selected location on Google Maps" src={"https://maps.google.com/maps?q="+encodeURIComponent(mapPreview)+"&output=embed"} loading="lazy" referrerPolicy="no-referrer-when-downgrade"/></div>}<div className="booking-heading"><div><span className="mini-label">LET'S GET YOU MOVING</span><h2>Where to?</h2></div><span className="live-pill"><i/> NIGERIA</span></div>
            <div className="mode-switch" role="tablist" aria-label="Choose a service">
              <button role="tab" aria-selected={mode === "ride"} className={mode === "ride" ? "selected" : ""} onClick={() => setMode("ride")}><span>↗</span> Ride</button>
              <button role="tab" aria-selected={mode === "haul"} className={mode === "haul" ? "selected" : ""} onClick={() => setMode("haul")}><span>▣</span> Send a load</button>
            </div>
            <form onSubmit={submitTrip}>
              <label className="field-label" htmlFor="pickup">{mode === "ride" ? "PICKUP LOCATION" : "PICKUP / COLLECTION"}</label>
              <LocationPicker id="pickup" value={pickup} onChange={setPickup} onSelect={point=>setMapPreview(point.display_name)} placeholder="Search pickup area, street or landmark" pinClass="pin-green"/>
              <div className="route-connector"><span/></div>
              <label className="field-label" htmlFor="destination">{mode === "ride" ? "YOUR DESTINATION" : "DELIVERY ADDRESS"}</label>
              <LocationPicker id="destination" value={destination} onChange={setDestination} onSelect={point=>setMapPreview(point.display_name)} placeholder="Search destination or nearby landmark" pinClass="pin-blue"/>
              {mode === "haul" ? <><label className="field-label vehicle-label" htmlFor="vehicle">VEHICLE / LOAD TYPE</label><select id="vehicle" value={vehicle} onChange={e=>setVehicle(e.target.value)}><option>Standard car</option><option>Bike / dispatch</option><option>Small van</option><option>Pickup truck</option><option>3-ton truck</option><option>Heavy-duty truck</option></select></> : <div className="service-note"><span>✦</span> Locations are checked against OpenStreetMap before booking</div>}
              <button className="button button-wide" type="submit" disabled={busy}>{busy ? "Locating / submitting…" : mode === "ride" ? "Request a ride" : "Request haulage"} <span>→</span></button>
            </form>
            <p className="booking-caption">No charge to request <span>·</span> Any fare must be confirmed before travel</p>
          </div>
          <div className="hero-card-note"><span className="shield">✓</span><span><strong>Your journey, your control</strong><small>Clear information at every step.</small></span><span className="note-arrow">↗</span></div>
        </div>
        <div className="hero-orb orb-one"/><div className="hero-orb orb-two"/>
      </section>

      {user && user.role === "customer" && <section className="activity-section" aria-live="polite">
        <div className="activity-heading"><div><span className="mini-label">YOUR ACCOUNT</span><h2>Recent requests</h2></div><button className="refresh-button" onClick={()=>void loadCustomerRequests()}>Refresh ↻</button></div>
        {requests.length ? <div className="request-list">{requests.map(item=><article className="request-row" key={item.id}><div><strong>{item.service_type === "ride" ? "Ride" : "Haulage"} · {item.pickup_label}</strong><span>To {item.destination_label}</span><small>Ref {item.id.slice(0,8).toUpperCase()}</small></div><span className={`status-pill status-${item.status}`}>{item.status.replace(/_/g," ")}</span></article>)}</div> : <p className="empty-requests">Your ride and haulage requests will appear here.</p>}
      </section>}

      {user && (user.role === "driver" || user.role === "haulier") && <section className="activity-section" aria-live="polite">
        <div className="activity-heading"><div><span className="mini-label">SERVICE PARTNER PORTAL</span><h2>{user.role === "driver" ? "Available rides" : "Available loads"}</h2></div><button className="refresh-button" onClick={()=>void loadJobs()}>Refresh ↻</button></div>
        {error && <p className="partner-hint">{error}</p>}
        {panelBusy && <p className="empty-requests">Loading requests…</p>}
        {!panelBusy && jobs.length === 0 && <p className="empty-requests">No available requests right now. An approved vehicle is required to receive jobs.</p>}
        <div className="request-list">{jobs.map(item=><article className="request-row" key={item.id}><div><strong>{item.pickup_label}</strong><span>To {item.destination_label}</span><small>{item.vehicle_category || item.service_type} · Ref {item.id.slice(0,8).toUpperCase()}</small></div><div className="partner-actions"><span className={`status-pill status-${item.status}`}>{item.status.replace(/_/g," ")}</span>{item.status === "requested" ? <button className="button button-small" disabled={panelBusy} onClick={()=>void acceptJob(item.id)}>Accept job</button> : item.status === "driver_assigned" ? <button className="button button-small" disabled={panelBusy} onClick={()=>void updateJob(item.id,"arriving")}>I'm arriving</button> : item.status === "arriving" ? <button className="button button-small" disabled={panelBusy} onClick={()=>void updateJob(item.id,"in_progress")}>Start trip</button> : item.status === "in_progress" ? <button className="button button-small" disabled={panelBusy} onClick={()=>void updateJob(item.id,"completed")}>Complete</button> : null}</div></article>)}</div>
      </section>}

      {user && (user.role === "driver" || user.role === "haulier") && <section className="activity-section">
        <div className="activity-heading"><div><span className="mini-label">PARTNER VERIFICATION</span><h2>Your vehicle onboarding</h2></div><button className="refresh-button" onClick={()=>void loadVehicles()}>Refresh ↻</button></div>
        <p className="empty-requests">Submit your vehicle details for operations review. Your partner account becomes active after an administrator approves a vehicle. Keep your original licence and insurance documents available for verification.</p>
        {vehicles.map(v=><article className="request-row" key={v.id}><div><strong>{v.make} {v.model} · {v.registration_number}</strong><span>{v.category} · {v.colour} · {v.manufacture_year}</span>{v.review_note&&<small>Review note: {v.review_note}</small>}</div><span className={`status-pill status-${v.verification_status}`}>{v.verification_status}</span></article>)}
        <form className="vehicle-form" onSubmit={submitVehicle}>
          <label>VEHICLE TYPE<select value={vehicleForm.category} onChange={e=>setVehicleForm({...vehicleForm,category:e.target.value})}><option value="motorcycle">Motorcycle / dispatch</option><option value="sedan">Sedan</option><option value="suv">SUV</option><option value="minibus">Minibus</option><option value="van">Van</option><option value="pickup">Pickup</option><option value="truck">Truck</option><option value="flatbed">Flatbed</option><option value="tipper">Tipper</option><option value="tanker">Tanker</option></select></label>
          <label>REGISTRATION NUMBER<input required value={vehicleForm.registrationNumber} onChange={e=>setVehicleForm({...vehicleForm,registrationNumber:e.target.value})} placeholder="e.g. ABC-123XY"/></label>
          <label>MAKE<input required value={vehicleForm.make} onChange={e=>setVehicleForm({...vehicleForm,make:e.target.value})} placeholder="Toyota"/></label>
          <label>MODEL<input required value={vehicleForm.model} onChange={e=>setVehicleForm({...vehicleForm,model:e.target.value})} placeholder="Corolla"/></label>
          <label>COLOUR<input required value={vehicleForm.colour} onChange={e=>setVehicleForm({...vehicleForm,colour:e.target.value})} placeholder="White"/></label>
          <label>YEAR<input required type="number" min="1980" max={new Date().getFullYear()+1} value={vehicleForm.manufactureYear} onChange={e=>setVehicleForm({...vehicleForm,manufactureYear:e.target.value})}/></label>
          <label>LOAD CAPACITY (KG, OPTIONAL)<input type="number" min="1" value={vehicleForm.capacityKg} onChange={e=>setVehicleForm({...vehicleForm,capacityKg:e.target.value})} placeholder="e.g. 1500"/></label>
          <label>DRIVER'S LICENCE NUMBER (OPTIONAL)<input value={vehicleForm.driverLicenseNumber} onChange={e=>setVehicleForm({...vehicleForm,driverLicenseNumber:e.target.value})}/></label>
          <label>INSURANCE POLICY NUMBER (OPTIONAL)<input value={vehicleForm.insurancePolicyNumber} onChange={e=>setVehicleForm({...vehicleForm,insurancePolicyNumber:e.target.value})}/></label>
          <button className="button button-wide" disabled={busy}>{busy?"Submitting…":"Submit vehicle for approval"} →</button>
        </form>
      </section>}

      <section className="trust-strip" id="safety"><div><strong>01</strong><span>Designed around<br/>Nigerian cities</span></div><div><strong>02</strong><span>Ride and haulage<br/>in one platform</span></div><div><strong>03</strong><span>Safety-first<br/>journey experience</span></div><div><strong>04</strong><span>Transparent<br/>trip information</span></div></section>
      <section className="services-section" id="how">
        <div className="section-intro"><span className="mini-label">ONE PLATFORM. MORE POSSIBILITIES.</span><h2>Whatever you need to move,<br/><span>we're moving with you.</span></h2><p>From getting across town to moving goods across states, NaijaRide brings everyday transport and logistics together.</p></div>
        <div className="service-grid">
          <article className="service-card ride-card"><div className="service-icon">↗</div><span className="card-index">01 / PERSONAL MOBILITY</span><h3>Your city.<br/>Your own pace.</h3><p>Get where you need to be with a ride experience designed for your everyday plans.</p><button onClick={()=>{setMode("ride");window.scrollTo({top:0,behavior:"smooth"});}}>Explore rides <span>→</span></button><div className="abstract-road"><i/><i/><i/></div></article>
          <article className="service-card haul-card"><div className="service-icon">▣</div><span className="card-index">02 / BUSINESS & LOGISTICS</span><h3>Move more.<br/>Worry less.</h3><p>Find the right vehicle for your cargo, from local deliveries to longer-distance haulage.</p><button onClick={()=>{setMode("haul");window.scrollTo({top:0,behavior:"smooth"});}}>Explore haulage <span>→</span></button><div className="abstract-boxes"><i/><i/><i/></div></article>
        </div>
      </section>
      <section className="closing-cta"><div><span className="mini-label">YOUR NEXT MOVE STARTS HERE</span><h2>Let's get moving.</h2><p>Create your account and be ready for the next release of NaijaRide services.</p></div><button className="button" onClick={()=>openAuth()}>Create your account <span>↗</span></button></section>
    </main>
    <footer><a className="brand footer-brand" href="#"><span className="brand-mark">N</span><span>Naija<span className="brand-accent">Ride</span></span></a><span>© {new Date().getFullYear()} NaijaRide Technologies</span><span>Built for Nigeria <b>●</b></span><small className="map-attribution">Location search © OpenStreetMap contributors</small></footer>

    {(notice || error) && !authOpen && <div className={error ? "toast toast-error" : "toast"} role="status"><span>{error || notice}</span><button onClick={()=>{setError("");setNotice("");}}>×</button></div>}
    {authOpen && <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setAuthOpen(false);}}><section className="auth-modal" role="dialog" aria-modal="true" aria-labelledby="auth-title">
      <button className="modal-close" onClick={()=>setAuthOpen(false)} aria-label="Close">×</button>
      <a className="brand modal-brand" href="#"><span className="brand-mark">N</span><span>Naija<span className="brand-accent">Ride</span></span></a>
      <span className="mini-label">{step === "details" ? (DEV_AUTH_BYPASS ? "DEVELOPMENT ACCESS · OTP DISABLED" : "GET STARTED WITH NAIJARIDE") : "PHONE VERIFICATION"}</span>
      <h2 id="auth-title">{step === "details" ? "Your journey starts here." : "Enter your code."}</h2>
      <p>{step === "details" ? (DEV_AUTH_BYPASS ? "Development mode: create your account without an SMS code. Phone verification is temporarily disabled." : "Create your account with your Nigerian phone number.") : `We sent a 6-digit code to ${phone}. It expires in 5 minutes.`}</p>
      {error && <div className="form-error" role="alert">{error}</div>}
      {notice && <div className="form-success" role="status">{notice}</div>}
      {step === "details" ? <form onSubmit={requestCode}>
        <label htmlFor="fullName">Full name</label><input id="fullName" value={fullName} onChange={e=>setFullName(e.target.value)} placeholder="Enter your full name" required minLength={2}/>
        <label htmlFor="phone">Mobile number</label><input id="phone" value={phone} onChange={e=>setPhone(e.target.value)} placeholder="+234 801 234 5678" inputMode="tel" required/>
        <label htmlFor="role">I want to join as</label><select id="role" value={role} onChange={e=>setRole(e.target.value as Role)}><option value="customer">Passenger / customer</option><option value="driver">Driver</option><option value="haulier">Haulier / logistics partner</option></select>
        <button className="button button-wide" disabled={busy}>{busy ? "Creating session…" : DEV_AUTH_BYPASS ? "Create account without code" : "Send verification code"} <span>→</span></button>
      </form> : <form onSubmit={verifyCode}>
        <label htmlFor="otp">6-digit verification code</label><input id="otp" value={code} onChange={e=>setCode(e.target.value.replace(/\D/g,"").slice(0,6))} placeholder="000000" inputMode="numeric" autoComplete="one-time-code" required minLength={6} maxLength={6}/>
        <button className="button button-wide" disabled={busy || code.length!==6}>{busy ? "Verifying…" : "Verify and continue"} <span>→</span></button>
        <button type="button" className="resend-button" onClick={()=>{setStep("details");setCode("");setError("");setNotice("");}}>Change number / resend code</button>
      </form>}
      <div className="auth-legal">By continuing, you agree to use NaijaRide responsibly. Your phone number identifies your account; SMS verification is temporarily disabled for development.</div>
    </section></div>}
  </div>;
}

export default App;
