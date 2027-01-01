import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, Pressable, SafeAreaView, ScrollView, StatusBar, StyleSheet, Text, TextInput, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Location from "expo-location";
import * as DocumentPicker from "expo-document-picker";
import { Linking } from "react-native";
import MapView, { Marker, Polyline, PROVIDER_GOOGLE, Region } from "react-native-maps";

const GOOGLE_MAPS_ENABLED = process.env.EXPO_PUBLIC_GOOGLE_MAPS_ENABLED === "true";

const API = (process.env.EXPO_PUBLIC_NAIJARIDE_API_URL || "https://naijaride-api.onrender.com").replace(/\/$/, "");
const DEV_BYPASS = process.env.EXPO_PUBLIC_NAIJARIDE_DEV_AUTH_BYPASS === "true";
type Role = "customer" | "driver" | "haulier";
type User = { id: string; fullName: string; phone: string; role: Role; accountStatus: string };
type Job = { id: string; service_type: string; status: string; pickup_label: string; destination_label: string; vehicle_category?: string; estimated_fare_kobo?: number | string | null; currency?: string };
type FareQuote = { distanceKm: number; billableKm: number; fareKobo: number; fareNaira: number; baseFareNaira: number; distanceFareNaira: number; currency: "NGN" };
type QuotedRoute = { key: string; pickupLat: number; pickupLng: number; destinationLat: number; destinationLng: number };
type Vehicle = { id: string; category: string; registration_number: string; make: string; model: string; verification_status: string };
type VehicleDocument = { id: string; document_type: string; mime_type: string; file_size_bytes: number; uploaded_at: string; downloadUrl: string };
type VehicleDocumentType = "driver_license" | "insurance" | "vehicle_registration";
type LiveLocation = { latitude: number; longitude: number; accuracy_m: number | null; heading_deg: number | null; speed_mps: number | null; recorded_at: string; is_fresh?: boolean };

async function api<T>(path: string, options: { method?: string; token?: string; body?: unknown } = {}): Promise<T> {
  const response = await fetch(API + path, {
    method: options.method || (options.body === undefined ? "GET" : "POST"),
    headers: { ...(options.body === undefined ? {} : { "Content-Type": "application/json" }), ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}) },
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Request failed. Please try again.");
  return data as T;
}
function normalizePhone(value: string) {
  let digits = value.trim().replace(/[\s()-]/g, "");
  if (digits.startsWith("+234")) digits = digits.slice(4);
  else if (digits.startsWith("234")) digits = digits.slice(3);
  if (digits.startsWith("0")) digits = digits.slice(1);
  return "+234" + digits;
}
async function geocode(address: string) {
  const result = await api<{ results: Array<{ lat: number; lon: number; display_name: string }> }>(
    "/v1/locations/search?q=" + encodeURIComponent(address)
  );
  if (!result.results.length) throw new Error("Location not found. Add a nearby landmark or more detail.");
  return { lat: result.results[0].lat, lng: result.results[0].lon };
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState("");
  const [ready, setReady] = useState(false);
  const [screen, setScreen] = useState<"home" | "activity" | "partner" | "profile">("home");
  const [settingsSection,setSettingsSection]=useState<"home"|"account"|"safety"|"preferences">("home");
  const [mode, setMode] = useState<"ride" | "haul">("ride");
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("+234");
  const [role, setRole] = useState<Role>("customer");
  const [code, setCode] = useState("");
  const [verifyStep, setVerifyStep] = useState(false);
  const [pickup, setPickup] = useState("");
  const [destination, setDestination] = useState("");
  const [fareQuote, setFareQuote] = useState<FareQuote | null>(null);
  const [quotedRoute, setQuotedRoute] = useState<QuotedRoute | null>(null);
  const [loadType, setLoadType] = useState("van");
  const [jobs, setJobs] = useState<Job[]>([]);
  const [history, setHistory] = useState<Job[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [vehicleDocuments, setVehicleDocuments] = useState<Record<string, VehicleDocument[]>>({});
  const [registration, setRegistration] = useState("");
  const [make, setMake] = useState("");
  const [model, setModel] = useState("");
  const [colour, setColour] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [liveLocations, setLiveLocations] = useState<Record<string, LiveLocation | null>>({});
  const [locationSharing, setLocationSharing] = useState(false);
  const [mapPickup, setMapPickup] = useState<{ latitude: number; longitude: number } | null>(null);
  const [mapDestination, setMapDestination] = useState<{ latitude: number; longitude: number } | null>(null);
  const [mapCurrent, setMapCurrent] = useState<{ latitude: number; longitude: number } | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const savedToken = await AsyncStorage.getItem("naijaride_token");
        const savedUser = await AsyncStorage.getItem("naijaride_user");
        if (savedToken && savedUser) {
          const profile = await api<{ user: User }>("/v1/auth/me", { token: savedToken });
          setToken(savedToken); setUser(profile.user);
        }
      } catch { await AsyncStorage.multiRemove(["naijaride_token", "naijaride_user"]); }
      finally { setReady(true); }
    })();
  }, []);

  const loadData = useCallback(async () => {
    if (!token || !user) return;
    try {
      if (user.role === "customer") {
        const result = await api<{ requests: Job[] }>("/v1/requests", { token });
        setHistory(result.requests);
      } else {
        const vehicleResult = await api<{ vehicles: Vehicle[] }>("/v1/vehicles/me", { token });
        setVehicles(vehicleResult.vehicles);
        const documentEntries = await Promise.all(vehicleResult.vehicles.map(async vehicle => {
          try {
            const result = await api<{ documents: VehicleDocument[] }>("/v1/vehicle-documents/" + vehicle.id, { token });
            return [vehicle.id, result.documents] as const;
          } catch { return [vehicle.id, []] as const; }
        }));
        setVehicleDocuments(Object.fromEntries(documentEntries));
        try {
          const jobResult = await api<{ requests: Job[] }>("/v1/requests/available", { token });
          setJobs(jobResult.requests);
        } catch (error) {
          setJobs([]);
          setMessage(error instanceof Error ? error.message : "Job access requires an approved vehicle.");
        }
      }
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not refresh your account."); }
  }, [token, user]);
  useEffect(() => { void loadData(); }, [loadData]);

  // Keep partner jobs and active trip state current without manual navigation.
  useEffect(() => {
    if (!token || !user || user.role === "customer") return;
    const timer = setInterval(() => { void loadData(); }, 20000);
    return () => clearInterval(timer);
  }, [token, user?.role, loadData]);

  const activePartnerTrip = jobs.find(job => ["driver_assigned", "arriving", "in_progress"].includes(job.status));

  // Drivers/hauliers share foreground GPS only while an assigned trip is active.
  useEffect(() => {
    if (!token || !user || user.role === "customer" || !activePartnerTrip) {
      setLocationSharing(false);
      return;
    }
    let subscription: Location.LocationSubscription | null = null;
    let cancelled = false;
    (async () => {
      try {
        const permission = await Location.requestForegroundPermissionsAsync();
        if (!permission.granted) {
          if (!cancelled) setMessage("Allow location access to share your position during an active trip.");
          return;
        }
        const current = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        if (!cancelled) {
          await api("/v1/requests/" + activePartnerTrip.id + "/location", {
            method: "PUT", token,
            body: { latitude: current.coords.latitude, longitude: current.coords.longitude,
              accuracyM: current.coords.accuracy ?? undefined, headingDeg: current.coords.heading ?? undefined,
              speedMps: current.coords.speed ?? undefined }
          });
          setLocationSharing(true);
        }
        subscription = await Location.watchPositionAsync(
          { accuracy: Location.Accuracy.Balanced, timeInterval: 5000, distanceInterval: 10 },
          position => {
            void api("/v1/requests/" + activePartnerTrip.id + "/location", {
              method: "PUT", token,
              body: { latitude: position.coords.latitude, longitude: position.coords.longitude,
                accuracyM: position.coords.accuracy ?? undefined, headingDeg: position.coords.heading ?? undefined,
                speedMps: position.coords.speed ?? undefined }
            }).then(() => setLocationSharing(true)).catch(() => setLocationSharing(false));
          }
        );
      } catch {
        if (!cancelled) setMessage("Live location could not start. Check your connection and location settings.");
      }
    })();
    return () => { cancelled = true; subscription?.remove(); };
  }, [token, user, activePartnerTrip?.id, activePartnerTrip?.status]);

  // Passengers refresh the latest assigned-partner position while a trip is active.
  useEffect(() => {
    if (!token || user?.role !== "customer") return;
    const active = history.filter(job => ["driver_assigned", "arriving", "in_progress"].includes(job.status));
    if (!active.length) return;
    let cancelled = false;
    const refresh = async () => {
      const entries = await Promise.all(active.map(async job => {
        try {
          const result = await api<{ location: LiveLocation | null }>("/v1/requests/" + job.id + "/location", { token });
          return [job.id, result.location] as const;
        } catch { return [job.id, null] as const; }
      }));
      if (!cancelled) setLiveLocations(previous => ({ ...previous, ...Object.fromEntries(entries) }));
    };
    void refresh();
    const timer = setInterval(() => { void refresh(); }, 5000);
    return () => { cancelled = true; clearInterval(timer); };
  }, [token, user?.role, history]);

  async function saveSession(result: { accessToken: string; user: User }) {
    await AsyncStorage.setItem("naijaride_token", result.accessToken);
    await AsyncStorage.setItem("naijaride_user", JSON.stringify(result.user));
    setToken(result.accessToken); setUser(result.user); setMessage(result.user.accountStatus === "active" ? "Welcome to NaijaRide." : "Partner account created. Vehicle verification is required before taking jobs.");
  }
  async function signIn() {
    const normalized = normalizePhone(phone);
    if (!/^\+234[789]\d{9}$/.test(normalized)) { setMessage("Enter a valid Nigerian mobile number."); return; }
    if (fullName.trim().length < 2) { setMessage("Enter your full name."); return; }
    setBusy(true); setMessage("");
    try {
      if (DEV_BYPASS) {
        const result = await api<{ accessToken: string; user: User }>("/v1/auth/dev/session", { body: { phone: normalized, fullName: fullName.trim(), role } });
        await saveSession(result);
      } else {
        await api("/v1/auth/otp/request", { body: { phone: normalized, fullName: fullName.trim(), role } });
        setPhone(normalized); setVerifyStep(true); setMessage("Verification code sent to your phone.");
      }
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not sign in."); }
    finally { setBusy(false); }
  }
  async function verify() {
    setBusy(true); setMessage("");
    try {
      const result = await api<{ accessToken: string; user: User }>("/v1/auth/otp/verify", { body: { phone: normalizePhone(phone), code } });
      await saveSession(result); setVerifyStep(false);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Code verification failed."); }
    finally { setBusy(false); }
  }
  async function signOut() {
    await AsyncStorage.multiRemove(["naijaride_token", "naijaride_user"]);
    setToken(""); setUser(null); setScreen("home"); setHistory([]); setJobs([]); setMessage("You have signed out.");
  }
  function currentRouteKey() {
    return [mode,pickup.trim(),destination.trim(),mode==="haul"?loadType:"standard"].join("|");
  }
  async function prepareFareQuote() {
    setMessage("Finding your locations…");
    const from = await geocode(pickup.trim());
    await new Promise(resolve => setTimeout(resolve, 1100));
    const to = await geocode(destination.trim());
    const key = currentRouteKey();
    const route = { key, pickupLat: from.lat, pickupLng: from.lng, destinationLat: to.lat, destinationLng: to.lng };
    setMapPickup({ latitude: from.lat, longitude: from.lng });
    setMapDestination({ latitude: to.lat, longitude: to.lng });
    try {
      const result = await api<{ quote: FareQuote }>("/v1/pricing/quote", {
        token,
        body: { service: mode, pickupLat: from.lat, pickupLng: from.lng,
          destinationLat: to.lat, destinationLng: to.lng,
          ...(mode === "haul" ? { vehicleCategory: loadType } : {}) }
      });
      setFareQuote(result.quote);
      setQuotedRoute(route);
      setMessage("Estimated fare: ₦" + result.quote.fareNaira.toLocaleString("en-NG",{minimumFractionDigits:2,maximumFractionDigits:2}) + ". Review the estimate and confirm your booking.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not calculate a fare estimate.";
      if (message.toLowerCase().includes("pricing has not yet been configured")) {
        setFareQuote(null);
        setQuotedRoute(route);
        setMessage("Fare pricing is not configured yet. You can still submit this request; operations will confirm the fare.");
        return;
      }
      throw error;
    }
  }
  async function useCurrentLocation() {
    setBusy(true);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) throw new Error("Allow location access to use your current pickup point.");
      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const point = { latitude: position.coords.latitude, longitude: position.coords.longitude };
      setMapCurrent(point); setMapPickup(point);
      const addresses = await Location.reverseGeocodeAsync(point);
      const address = addresses[0];
      const label = address ? [address.name, address.street, address.district, address.city, address.region].filter(Boolean).join(", ") : "";
      if (label) setPickup(label);
      setFareQuote(null); setQuotedRoute(null);
      setMessage(label ? "Current location added as your pickup." : "Current location pinned. Add a nearby landmark to identify the pickup.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not determine your current location."); }
    finally { setBusy(false); }
  }

  async function createRequest() {
    if (!user) { setMessage("Sign in to request a ride or haulage."); return; }
    if (user.role !== "customer") { setMessage("Only passenger accounts can create requests."); return; }
    if (pickup.trim().length < 3 || destination.trim().length < 3) { setMessage("Enter both pickup and destination."); return; }
    setBusy(true); setMessage("");
    try {
      const key = currentRouteKey();
      if (!quotedRoute || quotedRoute.key !== key) {
        await prepareFareQuote();
        return;
      }
      const result = await api<{ request: Job }>("/v1/requests", { token, body: {
        service: mode, pickupLabel: pickup.trim(), destinationLabel: destination.trim(),
        pickupLat: quotedRoute.pickupLat, pickupLng: quotedRoute.pickupLng,
        destinationLat: quotedRoute.destinationLat, destinationLng: quotedRoute.destinationLng,
        ...(mode === "haul" ? { vehicleCategory: loadType } : {})
      } });
      const savedFare = result.request.estimated_fare_kobo;
      setMessage("Request created. Reference: " + result.request.id.slice(0, 8).toUpperCase() +
        (savedFare != null ? " · Estimated fare ₦" + (Number(savedFare)/100).toLocaleString("en-NG",{minimumFractionDigits:2,maximumFractionDigits:2}) : " · Fare to be confirmed"));
      setPickup(""); setDestination(""); setFareQuote(null); setQuotedRoute(null); setScreen("activity"); await loadData();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not create request."); }
    finally { setBusy(false); }
  }

  function sendSOS(job: Job) {
    Alert.alert("Send SOS alert?", "This will notify the NaijaRide operations safety queue for this active trip. If you are in immediate danger, contact local emergency services as well.", [
      { text: "Cancel", style: "cancel" },
      { text: "Send SOS", style: "destructive", onPress: () => {
        void (async () => {
          setBusy(true); setMessage("");
          try {
            let coordinates: { latitude: number; longitude: number } | undefined;
            try {
              const permission = await Location.getForegroundPermissionsAsync();
              if (permission.granted) {
                const position = await Location.getCurrentPositionAsync({
                  accuracy: Location.Accuracy.Balanced,
                  mayShowUserSettingsDialog: true
                });
                coordinates = {
                  latitude: position.coords.latitude,
                  longitude: position.coords.longitude
                };
              }
            } catch {
              // SOS must still be sent when GPS is unavailable or permission is denied.
            }
            await api("/v1/incidents", {
              token,
              body: {
                requestId: job.id,
                category: "emergency",
                description: "Emergency assistance requested from the active trip.",
                ...(coordinates ?? {})
              }
            });
            setMessage("SOS alert sent to NaijaRide operations. If you are in immediate danger, contact local emergency services.");
          } catch (error) {
            setMessage(error instanceof Error ? error.message : "Could not send SOS alert.");
          } finally { setBusy(false); }
        })();
      } }
    ]);
  }

  async function uploadVehicleDocument(vehicleId: string, documentType: VehicleDocumentType) {
    setBusy(true); setMessage("");
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: ["application/pdf", "image/jpeg", "image/png"],
        copyToCacheDirectory: true,
        multiple: false
      });
      if (picked.canceled || !picked.assets?.length) return;
      const asset = picked.assets[0];
      if (asset.size && asset.size > 8 * 1024 * 1024) {
        setMessage("Choose a document smaller than 8 MB.");
        return;
      }
      const fileResponse = await fetch(asset.uri);
      if (!fileResponse.ok) throw new Error("Could not read the selected document.");
      const file = await fileResponse.blob();
      if (!file.size || file.size > 8 * 1024 * 1024) throw new Error("Document must be between 1 byte and 8 MB.");
      const mimeType = asset.mimeType || file.type || "application/octet-stream";
      const response = await fetch(API + "/v1/vehicle-documents/" + vehicleId + "/" + documentType, {
        method: "PUT",
        headers: { Authorization: "Bearer " + token, "Content-Type": mimeType },
        body: file
      });
      const result = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(result.error || "Document upload failed.");
      setMessage("Document uploaded securely.");
      await loadData();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not upload the document.");
    } finally { setBusy(false); }
  }

  function openVehicleDocument(document: VehicleDocument) {
    void Linking.openURL(document.downloadUrl).catch(() => setMessage("Could not open the document."));
  }

  function navigateToJob(job: Job) {
    const destinationUrl = "https://www.google.com/maps/dir/?api=1&destination=" + encodeURIComponent(job.destination_label);
    void Linking.openURL(destinationUrl).catch(() => setMessage("Could not open Maps on this device."));
  }

  async function partnerAction(id: string, action: "accept" | "arriving" | "in_progress" | "completed") {
    setBusy(true); setMessage("");
    try {
      if (action === "accept") await api("/v1/requests/" + id + "/accept", { token, body: {} });
      else await api("/v1/requests/" + id + "/status", { method: "PATCH", token, body: { status: action } });
      setMessage(action === "accept" ? "Job accepted." : "Trip status updated."); await loadData();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not update job."); }
    finally { setBusy(false); }
  }
  async function addVehicle() {
    if (!registration.trim() || !make.trim() || !model.trim() || !colour.trim()) { setMessage("Complete all vehicle details."); return; }
    setBusy(true); setMessage("");
    try {
      await api("/v1/vehicles", { token, body: { category: user?.role === "driver" ? "sedan" : loadType, registrationNumber: registration.trim(), make: make.trim(), model: model.trim(), colour: colour.trim(), manufactureYear: new Date().getFullYear() } });
      setRegistration(""); setMake(""); setModel(""); setColour(""); setMessage("Vehicle submitted for verification."); await loadData();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not submit vehicle."); }
    finally { setBusy(false); }
  }

  if (!ready) return <SafeAreaView style={s.center}><ActivityIndicator color="#a8e66b" size="large" /></SafeAreaView>;
  return <SafeAreaView style={s.safe}>
    <StatusBar barStyle="light-content" />
    <View style={s.header}><Text style={s.logo}>Naija<Text style={s.accent}>Ride</Text></Text><Text style={s.country}>NIGERIA · NGN</Text></View>
    <KeyboardAvoidingView style={s.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        {!user ? <View>
          <Text style={s.eyebrow}>MOVE WITH CONFIDENCE</Text><Text style={s.hero}>Every journey.{"\n"}One better way.</Text>
          <Text style={s.sub}>Reliable rides and dependable haulage, built around how Nigeria moves.</Text>
          <View style={s.panel}>
            <Text style={s.panelTitle}>{verifyStep ? "Verify your number" : "Get started"}</Text>
            {!verifyStep ? <>
              <Field label="FULL NAME" value={fullName} onChange={setFullName} placeholder="Your full name" />
              <Field label="PHONE NUMBER" value={phone} onChange={setPhone} placeholder="+2348012345678" keyboard="phone-pad" />
              <Text style={s.label}>I WANT TO CONTINUE AS</Text>
              <View style={s.roleRow}>{(["customer","driver","haulier"] as Role[]).map(item=><Choice key={item} active={role===item} onPress={()=>setRole(item)}>{item==="customer"?"Passenger":item==="driver"?"Driver":"Haulier"}</Choice>)}</View>
              <Primary title={busy ? "Please wait…" : DEV_BYPASS ? "Create development account" : "Continue"} onPress={signIn} disabled={busy} />
              {DEV_BYPASS && <Text style={s.hint}>Development sign-in is enabled. Phone OTP is bypassed.</Text>}
            </> : <>
              <Text style={s.sub}>Enter the six-digit code sent to {phone}.</Text>
              <Field label="VERIFICATION CODE" value={code} onChange={setCode} placeholder="000000" keyboard="number-pad" />
              <Primary title={busy ? "Verifying…" : "Verify and continue"} onPress={verify} disabled={busy} />
              <Pressable onPress={()=>setVerifyStep(false)}><Text style={s.link}>Change phone number</Text></Pressable>
            </>}
          </View>
          <Text style={s.footnote}>By continuing, you agree to use NaijaRide responsibly and provide accurate account details.</Text>
        </View> : <>
          <View style={s.welcome}><View><Text style={s.eyebrow}>WELCOME BACK</Text><Text style={s.heroSmall}>Hello, {user.fullName.split(" ")[0]}.</Text></View><View style={s.avatar}><Text style={s.avatarText}>{user.fullName.slice(0,1).toUpperCase()}</Text></View></View>
          <View style={s.status}><View style={s.dot}/><Text style={s.statusText}>{user.role.toUpperCase()} · {user.accountStatus.replace("_"," ").toUpperCase()}</Text></View>
          {user.role === "customer" ? screen === "activity" ? <View style={s.panel}><Text style={s.panelTitle}>Your requests</Text>{history.length ? history.map(item=><View key={item.id}><JobCard job={item}/>{["driver_assigned","arriving","in_progress"].includes(item.status) && <><TrackingCard location={liveLocations[item.id] ?? null} onOpenMap={loc => { if (loc) void Linking.openURL("https://www.google.com/maps/search/?api=1&query=" + loc.latitude + "," + loc.longitude); }}/><Pressable disabled={busy} onPress={()=>sendSOS(item)} style={{backgroundColor:"#8d2635",padding:13,borderRadius:10,marginTop:8,alignItems:"center"}}><Text style={{color:"#fff",fontWeight:"800"}}>{busy?"PLEASE WAIT…":"SOS · EMERGENCY ASSISTANCE"}</Text></Pressable></>}</View>) : <Text style={s.sub}>Your ride and haulage history will appear here.</Text>}<Primary title="Refresh" onPress={loadData}/></View> : screen === "profile" ? <SettingsPanel user={user} section={settingsSection} onOpen={setSettingsSection} onSignOut={signOut} onPartner={()=>setScreen("partner")}/> : <View style={s.panel}>
            <Text style={s.panelTitle}>Where are you going?</Text>
            <MapPanel pickup={mapPickup} destination={mapDestination} current={mapCurrent} onUseCurrentLocation={useCurrentLocation} onOpenMaps={() => {
              const origin = mapPickup ? `${mapPickup.latitude},${mapPickup.longitude}` : "";
              const dest = mapDestination ? `${mapDestination.latitude},${mapDestination.longitude}` : "";
              const query = dest ? `https://www.google.com/maps/dir/?api=1${origin ? `&origin=${origin}` : ""}&destination=${dest}` : "https://www.google.com/maps";
              void Linking.openURL(query).catch(() => setMessage("Could not open Google Maps on this device."));
            }} />
            <View style={s.roleRow}><Choice active={mode==="ride"} onPress={()=>{setMode("ride");setFareQuote(null);setQuotedRoute(null);}}>Ride</Choice><Choice active={mode==="haul"} onPress={()=>{setMode("haul");setFareQuote(null);setQuotedRoute(null);}}>Send a load</Choice></View>
            <LocationField label="PICKUP LOCATION" value={pickup} onChange={v=>{setPickup(v);setFareQuote(null);setQuotedRoute(null);}} placeholder="Search pickup area, street or landmark" />
            <LocationField label="DESTINATION" value={destination} onChange={v=>{setDestination(v);setFareQuote(null);setQuotedRoute(null);}} placeholder="Search destination or nearby landmark" />
            {mode==="haul" && <><Text style={s.label}>VEHICLE CATEGORY</Text><View style={s.roleRow}>{["van","pickup","truck","flatbed"].map(item=><Choice key={item} active={loadType===item} onPress={()=>{setLoadType(item);setFareQuote(null);setQuotedRoute(null);}}>{item}</Choice>)}</View></>}
            {fareQuote && <View style={s.quoteCard}><Text style={s.quoteLabel}>ESTIMATED FARE</Text><Text style={s.quoteAmount}>₦{fareQuote.fareNaira.toLocaleString("en-NG",{minimumFractionDigits:2,maximumFractionDigits:2})}</Text><Text style={s.quoteMeta}>{fareQuote.distanceKm.toFixed(2)} km route · {fareQuote.billableKm} billable km</Text><Text style={s.quoteMeta}>Includes base fare and distance charge. Final fare may change if the route changes.</Text></View>}<Primary title={busy ? "Please wait…" : quotedRoute && quotedRoute.key===currentRouteKey() ? (fareQuote ? "Confirm booking" : "Submit request") : "Get fare estimate"} onPress={createRequest} disabled={busy}/>
            <Text style={s.hint}>Locations are searched within Nigeria. Any fare must be confirmed before travel.</Text>
          </View> : screen === "profile" ? <SettingsPanel user={user} section={settingsSection} onOpen={setSettingsSection} onSignOut={signOut} onPartner={()=>setScreen("partner")}/> : <View style={s.panel}>
            <Text style={s.panelTitle}>Partner workspace</Text>
            <Text style={s.sub}>Register a vehicle to unlock job access after operations approval.</Text>
            <Field label="VEHICLE REGISTRATION" value={registration} onChange={setRegistration} placeholder="ABC-123-XY"/>
            <Field label="MAKE" value={make} onChange={setMake} placeholder="Toyota"/>
            <Field label="MODEL" value={model} onChange={setModel} placeholder="Corolla"/>
            <Field label="COLOUR" value={colour} onChange={setColour} placeholder="Silver"/>
            <Primary title={busy ? "Submitting…" : "Submit vehicle"} onPress={addVehicle} disabled={busy}/>
            {vehicles.map(v=><View key={v.id} style={s.vehicleCard}>
              <Text style={s.vehicle}>{v.make} {v.model} · {v.registration_number} · {v.verification_status.replace(/_/g," ")}</Text>
              <Text style={s.label}>VEHICLE DOCUMENTS · PDF / JPG / PNG · MAX 8 MB</Text>
              {(["driver_license","insurance","vehicle_registration"] as VehicleDocumentType[]).map(type=>{
                const uploaded = (vehicleDocuments[v.id] || []).find(doc=>doc.document_type===type);
                const title = type==="driver_license"?"Driver's licence":type==="insurance"?"Insurance certificate":"Vehicle registration";
                return <View key={type} style={s.documentRow}>
                  <View style={s.documentInfo}>
                    <Text style={s.documentTitle}>{title}</Text>
                    <Text style={s.documentMeta}>{uploaded ? "Uploaded · "+new Date(uploaded.uploaded_at).toLocaleDateString() : "Not uploaded"}</Text>
                  </View>
                  {uploaded ? <Pressable onPress={()=>openVehicleDocument(uploaded)}><Text style={s.link}>View</Text></Pressable> : null}
                  <Pressable disabled={busy} onPress={()=>uploadVehicleDocument(v.id,type)}><Text style={s.documentAction}>{uploaded?"Replace":"Upload"}</Text></Pressable>
                </View>;
              })}
            </View>)}
            <View style={s.locationStatus}><View style={[s.dot, !locationSharing && { backgroundColor: "#8294a8" }]}/><Text style={s.hint}>{locationSharing ? "Live GPS sharing is active for your assigned trip." : "GPS sharing starts automatically when an active trip is assigned."}</Text></View>
            <Text style={s.panelTitle}>Available jobs</Text>
            {jobs.length ? jobs.map(job=><View key={job.id}><JobCard job={job}/><Primary title="Navigate to destination" onPress={()=>navigateToJob(job)}/><Primary title={job.status==="requested"?"Accept job":job.status==="driver_assigned"?"I'm arriving":job.status==="arriving"?"Start trip":"Complete trip"} onPress={()=>partnerAction(job.id,job.status==="requested"?"accept":job.status==="driver_assigned"?"arriving":job.status==="arriving"?"in_progress":"completed")} disabled={busy || job.status==="completed"}/>{["driver_assigned","arriving","in_progress"].includes(job.status)&&<Pressable disabled={busy} onPress={()=>sendSOS(job)} style={{backgroundColor:"#8d2635",padding:13,borderRadius:10,marginTop:8,alignItems:"center"}}><Text style={{color:"#fff",fontWeight:"800"}}>{busy?"PLEASE WAIT…":"SOS · EMERGENCY ASSISTANCE"}</Text></Pressable>}</View>) : <Text style={s.sub}>No jobs available. An approved vehicle is required.</Text>}
            <Primary title={busy ? "Refreshing…" : "Refresh jobs"} onPress={loadData} disabled={busy}/>
          </View>}
          {message ? <Text style={s.message}>{message}</Text> : null}
        </>}
        {message && !user ? <Text style={s.message}>{message}</Text> : null}
      </ScrollView>
    </KeyboardAvoidingView>
    {user && <View style={s.tabbar}>
      <Tab title="Home" active={screen==="home"} onPress={()=>setScreen("home")}/>
      <Tab title={user.role==="customer"?"Activity":"Partner"} active={screen==="activity"||screen==="partner"} onPress={()=>setScreen(user.role==="customer"?"activity":"partner")}/>
      <Tab title="Settings" active={screen==="profile"} onPress={()=>{setSettingsSection("home");setScreen("profile");}}/>
    </View>}
  </SafeAreaView>;
}

function MapPanel({pickup,destination,current,onUseCurrentLocation,onOpenMaps}:{pickup:{latitude:number;longitude:number}|null;destination:{latitude:number;longitude:number}|null;current:{latitude:number;longitude:number}|null;onUseCurrentLocation:()=>void;onOpenMaps:()=>void}) {
  const points = [pickup, destination].filter((point): point is {latitude:number;longitude:number} => Boolean(point));
  const center = points.length === 2 ? {latitude:(points[0].latitude+points[1].latitude)/2,longitude:(points[0].longitude+points[1].longitude)/2} : points[0] || current || {latitude:9.082,longitude:8.6753};
  const latitudeDelta = points.length === 2 ? Math.max(0.025,Math.abs(points[0].latitude-points[1].latitude)*1.8) : 0.12;
  const longitudeDelta = points.length === 2 ? Math.max(0.025,Math.abs(points[0].longitude-points[1].longitude)*1.8) : 0.12;
  const region: Region = {...center,latitudeDelta,longitudeDelta};
  return <View style={s.mapPanel}>
    {GOOGLE_MAPS_ENABLED ? <MapView provider={PROVIDER_GOOGLE} style={s.map} region={region} showsCompass showsScale toolbarEnabled>
      {pickup && <Marker coordinate={pickup} title="Pickup location" pinColor="#20a45a" />}
      {destination && <Marker coordinate={destination} title="Destination" pinColor="#df4858" />}
      {current && <Marker coordinate={current} title="Your current location" pinColor="#2878d0" />}
      {pickup && destination && <Polyline coordinates={[pickup,destination]} strokeColor="#1685e8" strokeWidth={5} />}
    </MapView> : <View style={s.mapFallback}><Text style={s.mapFallbackTitle}>Google Maps setup required</Text><Text style={s.mapFallbackText}>The map screen is integrated. Add a restricted Google Maps API key to the Android build to display live Google map tiles.</Text><Pressable onPress={onOpenMaps}><Text style={s.link}>Open Google Maps ↗</Text></Pressable></View>}
    <View style={s.mapActions}><Pressable onPress={onUseCurrentLocation} style={s.mapAction}><Text style={s.mapActionText}>◎  Use my location</Text></Pressable><Pressable onPress={onOpenMaps} style={s.mapAction}><Text style={s.mapActionText}>Open Maps ↗</Text></Pressable></View>
    {pickup && destination ? <Text style={s.mapCaption}>Pickup and destination are pinned. Route preview is indicative; follow live navigation for road conditions.</Text> : <Text style={s.mapCaption}>Select your pickup and destination to preview both points on the map.</Text>}
  </View>;
}

function SettingsPanel({user,section,onOpen,onSignOut,onPartner}:{user:User;section:"home"|"account"|"safety"|"preferences";onOpen:(section:"home"|"account"|"safety"|"preferences")=>void;onSignOut:()=>void;onPartner:()=>void}) {
 const row=(title:string,subtitle:string,action:()=>void)=> <Pressable key={title} onPress={action} style={s.settingsRow}><View style={s.settingsRowText}><Text style={s.settingsRowTitle}>{title}</Text><Text style={s.settingsRowSub}>{subtitle}</Text></View><Text style={s.settingsArrow}>›</Text></Pressable>;
 if(section!=="home") return <View style={s.panel}>
   <Pressable onPress={()=>onOpen("home")} style={s.settingsBack}><Text style={s.link}>‹  Settings</Text></Pressable>
   <Text style={s.panelTitle}>{section==="account"?"Personal information":section==="safety"?"Safety centre":"App preferences"}</Text>
   {section==="account" ? <>
     <View style={s.settingsDetail}><Text style={s.label}>FULL NAME</Text><Text style={s.settingsValue}>{user.fullName}</Text></View>
     <View style={s.settingsDetail}><Text style={s.label}>PHONE NUMBER</Text><Text style={s.settingsValue}>{user.phone}</Text></View>
     <View style={s.settingsDetail}><Text style={s.label}>ACCOUNT TYPE</Text><Text style={s.settingsValue}>{user.role==="customer"?"Passenger":user.role==="driver"?"Driver partner":"Haulage partner"}</Text></View>
     <View style={s.settingsDetail}><Text style={s.label}>ACCOUNT STATUS</Text><Text style={s.settingsValue}>{user.accountStatus.replace(/_/g," ")}</Text></View>
     <Text style={s.hint}>Your phone number is your account identifier. Contact operations to request a verified change.</Text>
   </> : section==="safety" ? <>
     <View style={s.settingsInfo}><Text style={s.settingsRowTitle}>Emergency assistance</Text><Text style={s.settingsRowSub}>During an active trip, use the SOS button on the trip card to alert NaijaRide operations. If you are in immediate danger, call Nigeria's emergency number.</Text></View>
     <Primary title="Call emergency services · 112" onPress={()=>void Linking.openURL("tel:112").catch(()=>Alert.alert("Unable to open phone","Please dial 112 from your phone."))}/>
     <View style={s.settingsInfo}><Text style={s.settingsRowTitle}>Location sharing</Text><Text style={s.settingsRowSub}>{user.role==="customer"?"The app displays the assigned partner's latest shared GPS position during an active trip.":"Your foreground GPS position is shared only while an assigned trip is active."}</Text></View>
     <View style={s.settingsInfo}><Text style={s.settingsRowTitle}>SOS reports</Text><Text style={s.settingsRowSub}>SOS alerts are sent to the NaijaRide operations safety queue with available trip and location context.</Text></View>
   </> : <>
     <View style={s.settingsDetail}><Text style={s.label}>COUNTRY / REGION</Text><Text style={s.settingsValue}>Nigeria · Automatic</Text></View>
     <View style={s.settingsDetail}><Text style={s.label}>CURRENCY</Text><Text style={s.settingsValue}>Nigerian Naira (NGN) · ₦</Text></View>
     <View style={s.settingsDetail}><Text style={s.label}>LANGUAGE</Text><Text style={s.settingsValue}>Device language</Text></View>
     <View style={s.settingsInfo}><Text style={s.settingsRowSub}>Country and base currency are automatically selected. Language follows your device settings. No manual currency selector is required.</Text></View>
     <View style={s.settingsDetail}><Text style={s.label}>APP VERSION</Text><Text style={s.settingsValue}>NaijaRide 0.1.1</Text></View>
   </>}
 </View>;
 return <View style={s.panel}>
   <Text style={s.panelTitle}>Settings</Text>
   <View style={s.settingsIdentity}><View style={s.avatar}><Text style={s.avatarText}>{user.fullName.slice(0,1).toUpperCase()}</Text></View><View style={{flex:1}}><Text style={s.profileName}>{user.fullName}</Text><Text style={s.settingsRowSub}>{user.phone}</Text><Text style={s.settingsRole}>{user.role==="customer"?"PASSENGER":user.role==="driver"?"DRIVER PARTNER":"HAULAGE PARTNER"} · {user.accountStatus.replace(/_/g," ").toUpperCase()}</Text></View></View>
   <Text style={s.settingsGroup}>ACCOUNT</Text>
   {row("Personal information","Name, phone number and account status",()=>onOpen("account"))}
   {user.role!=="customer" ? row("Vehicle & documents","Manage your registered vehicles and verification files",onPartner) : null}
   <Text style={s.settingsGroup}>SAFETY</Text>
   {row("Safety centre","Emergency assistance and trip location sharing",()=>onOpen("safety"))}
   <Text style={s.settingsGroup}>PREFERENCES</Text>
   {row("App preferences","Country, currency and language",()=>onOpen("preferences"))}
   <Pressable onPress={onSignOut} style={s.signOutRow}><Text style={s.signOutText}>Sign out</Text></Pressable>
 </View>;
}

function LocationField({label,value,onChange,placeholder}:{label:string;value:string;onChange:(v:string)=>void;placeholder:string}) {
 const [results,setResults]=useState<Array<{lat:number;lon:number;display_name:string}>>([]); const [open,setOpen]=useState(false); const [loading,setLoading]=useState(false); const [selected,setSelected]=useState("");
 useEffect(()=>{const q=value.trim();if(q.length<3){setResults([]);setOpen(false);return;}let active=true;const timer=setTimeout(async()=>{setLoading(true);try{const r=await api<{results:Array<{lat:number;lon:number;display_name:string}>}>("/v1/locations/search?q="+encodeURIComponent(q));if(active){setResults(r.results);setOpen(true);}}catch{if(active){setResults([]);setOpen(false);}}finally{if(active)setLoading(false);}},450);return()=>{active=false;clearTimeout(timer);};},[value]);
 const openMaps=(name:string)=>{void Linking.openURL("https://www.google.com/maps/search/?api=1&query="+encodeURIComponent(name)).catch(()=>{});};
 return <View style={s.fieldWrap}><Text style={s.label}>{label}</Text><TextInput value={value} onChangeText={v=>{onChange(v);setSelected("");}} placeholder={placeholder} placeholderTextColor="#8294a8" autoCapitalize="none" style={s.input}/>{loading&&<Text style={{color:"#9aabc0",fontSize:11,marginTop:5}}>Searching Nigerian locations…</Text>}{open&&results.length>0&&<View style={{backgroundColor:"#10263a",borderWidth:1,borderColor:"#29445d",borderRadius:10,marginTop:5,overflow:"hidden"}}>{results.map((item,index)=><Pressable key={item.lat+":"+item.lon+":"+index} onPress={()=>{onChange(item.display_name);setSelected(item.display_name);setOpen(false);}} style={{padding:12,borderBottomWidth:index===results.length-1?0:1,borderBottomColor:"#29445d"}}><Text style={{color:"#f3f7fb",fontSize:12,lineHeight:18}}>⌖  {item.display_name}</Text></Pressable>)}</View>}{open&&!loading&&results.length===0&&<Text style={{color:"#9aabc0",fontSize:11,marginTop:6}}>No exact match. Add an area, street, estate or nearby landmark.</Text>}{selected!==""&&<Pressable onPress={()=>openMaps(selected)} style={{alignSelf:"flex-start",paddingVertical:8}}><Text style={{color:"#a8e66b",fontWeight:"700",fontSize:12}}>View selected location in Google Maps ↗</Text></Pressable>}</View>;
}

function Field({label,value,onChange,placeholder,keyboard}:{label:string;value:string;onChange:(v:string)=>void;placeholder:string;keyboard?:"default"|"phone-pad"|"number-pad"}) {
  return <View style={s.fieldWrap}><Text style={s.label}>{label}</Text><TextInput value={value} onChangeText={onChange} placeholder={placeholder} placeholderTextColor="#8294a8" keyboardType={keyboard||"default"} autoCapitalize="none" style={s.input}/></View>;
}
function Primary({title,onPress,disabled}:{title:string;onPress:()=>void;disabled?:boolean}) {
  return <Pressable onPress={onPress} disabled={disabled} style={[s.button,disabled&&s.disabled]}><Text style={s.buttonText}>{title}</Text></Pressable>;
}
function Choice({children,active,onPress}:{children:string;active:boolean;onPress:()=>void}) {
  return <Pressable onPress={onPress} style={[s.choice,active&&s.choiceActive]}><Text style={[s.choiceText,active&&s.choiceTextActive]}>{children}</Text></Pressable>;
}
function JobCard({job}:{job:Job}) {
  return <View style={s.job}><Text style={s.jobTitle}>{job.service_type==="ride"?"Ride":"Haulage"} · {job.status.replace(/_/g," ")}</Text><Text style={s.jobLine}>From: {job.pickup_label}</Text><Text style={s.jobLine}>To: {job.destination_label}</Text>{job.estimated_fare_kobo != null && <Text style={s.jobLine}>Estimated fare: ₦{(Number(job.estimated_fare_kobo)/100).toLocaleString("en-NG",{minimumFractionDigits:2,maximumFractionDigits:2})}</Text>}<Text style={s.jobRef}>REF {job.id.slice(0,8).toUpperCase()}</Text></View>;
}
function TrackingCard({location,onOpenMap}:{location:LiveLocation|null;onOpenMap:(location:LiveLocation|null)=>void}) {
  return <View style={s.tracking}>
    <Text style={s.trackingTitle}>LIVE DRIVER LOCATION</Text>
    {location ? <>
      <Text style={s.trackingCoords}>{location.latitude.toFixed(5)}, {location.longitude.toFixed(5)}</Text>
      <Text style={s.trackingMeta}>{location.is_fresh === false ? "Last update is older than 60 seconds" : "Latest position received"} · {new Date(location.recorded_at).toLocaleTimeString()}</Text>
      <Pressable onPress={()=>onOpenMap(location)}><Text style={s.link}>Open location in Maps</Text></Pressable>
    </> : <Text style={s.trackingMeta}>Waiting for the assigned driver to share a GPS position…</Text>}
  </View>;
}
function Tab({title,active,onPress}:{title:string;active:boolean;onPress:()=>void}) {
  return <Pressable onPress={onPress} style={s.tab}><Text style={[s.tabText,active&&s.tabActive]}>{title}</Text></Pressable>;
}
const s=StyleSheet.create({
 safe:{flex:1,backgroundColor:"#071a2b"},flex:{flex:1},center:{flex:1,alignItems:"center",justifyContent:"center",backgroundColor:"#071a2b"},
 header:{height:64,paddingHorizontal:22,flexDirection:"row",alignItems:"center",justifyContent:"space-between",borderBottomWidth:1,borderBottomColor:"#193047"},
 logo:{fontSize:25,fontWeight:"900",color:"#fff"},accent:{color:"#a8e66b"},country:{fontSize:10,color:"#9aabc0",letterSpacing:1.2,fontWeight:"700"},
 content:{padding:22,paddingBottom:40},eyebrow:{fontSize:10,color:"#a8e66b",letterSpacing:2,fontWeight:"800",marginBottom:10},
 hero:{fontSize:37,lineHeight:43,fontWeight:"900",color:"#fff",marginBottom:12},heroSmall:{fontSize:29,fontWeight:"900",color:"#fff"},
 sub:{fontSize:14,lineHeight:21,color:"#a9b8ca",marginBottom:20},panel:{backgroundColor:"#10243a",borderWidth:1,borderColor:"#23405b",borderRadius:20,padding:18,marginTop:16},
 panelTitle:{fontSize:20,fontWeight:"800",color:"#fff",marginBottom:18},fieldWrap:{marginBottom:14},label:{fontSize:10,color:"#a6b7ca",fontWeight:"800",letterSpacing:1.1,marginBottom:7},
 input:{height:50,borderRadius:11,backgroundColor:"#091a2b",borderWidth:1,borderColor:"#29435c",paddingHorizontal:13,color:"#fff",fontSize:14},
 roleRow:{flexDirection:"row",flexWrap:"wrap",gap:8,marginBottom:15},choice:{paddingHorizontal:13,paddingVertical:10,borderRadius:10,borderWidth:1,borderColor:"#36506a",backgroundColor:"#0b1d30"},choiceActive:{backgroundColor:"#a8e66b",borderColor:"#a8e66b"},choiceText:{color:"#c5d1df",fontSize:12,fontWeight:"700"},choiceTextActive:{color:"#10200a"},
 button:{height:52,backgroundColor:"#a8e66b",borderRadius:12,alignItems:"center",justifyContent:"center",marginTop:8},buttonText:{fontWeight:"900",color:"#10200a",fontSize:14},disabled:{opacity:.55},
 hint:{fontSize:11,color:"#8da0b6",lineHeight:17,marginTop:12},footnote:{fontSize:11,color:"#8294a8",lineHeight:17,marginTop:18},
 message:{color:"#c5e9a0",backgroundColor:"#163622",padding:12,borderRadius:10,marginTop:15,fontSize:12,lineHeight:18},
 welcome:{flexDirection:"row",justifyContent:"space-between",alignItems:"center",marginBottom:18},avatar:{width:44,height:44,borderRadius:22,backgroundColor:"#a8e66b",alignItems:"center",justifyContent:"center"},avatarText:{fontSize:18,fontWeight:"900",color:"#10200a"},
 status:{flexDirection:"row",alignItems:"center",gap:8,marginBottom:10},dot:{width:7,height:7,borderRadius:4,backgroundColor:"#a8e66b"},statusText:{fontSize:10,color:"#a8e66b",letterSpacing:1,fontWeight:"800"},
 tracking:{padding:12,borderRadius:11,backgroundColor:"#0b2635",borderWidth:1,borderColor:"#315b4c",marginBottom:10},trackingTitle:{fontSize:9,color:"#a8e66b",fontWeight:"900",letterSpacing:1.1,marginBottom:6},trackingCoords:{fontSize:13,color:"#fff",fontWeight:"800"},trackingMeta:{fontSize:11,color:"#a9b8ca",lineHeight:17,marginTop:5},locationStatus:{flexDirection:"row",alignItems:"center",gap:8,marginBottom:10},
 job:{padding:13,borderRadius:12,backgroundColor:"#0a1b2c",borderWidth:1,borderColor:"#28435d",marginBottom:9},jobTitle:{color:"#fff",fontSize:13,fontWeight:"800",textTransform:"capitalize",marginBottom:8},jobLine:{color:"#b4c2d1",fontSize:12,marginBottom:4},jobRef:{color:"#8da0b6",fontSize:9,marginTop:7,letterSpacing:1},quoteCard:{padding:14,backgroundColor:"#0b2635",borderWidth:1,borderColor:"#315b4c",borderRadius:12,marginTop:14},quoteLabel:{fontSize:9,color:"#a8e66b",fontWeight:"900",letterSpacing:1.2},quoteAmount:{fontSize:27,color:"#fff",fontWeight:"900",marginVertical:5},quoteMeta:{fontSize:11,color:"#a9b8ca",lineHeight:17,marginTop:3},vehicle:{color:"#d2e2cf",fontSize:12,paddingVertical:8},vehicleCard:{padding:12,backgroundColor:"#0a1b2c",borderRadius:12,borderWidth:1,borderColor:"#28435d",marginTop:10},documentRow:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",gap:8,paddingVertical:10,borderTopWidth:1,borderTopColor:"#203a53"},documentInfo:{flex:1},documentTitle:{fontSize:12,color:"#fff",fontWeight:"700"},documentMeta:{fontSize:10,color:"#8da0b6",marginTop:3},documentAction:{fontSize:11,color:"#a8e66b",fontWeight:"900"},profileName:{fontSize:18,fontWeight:"800",color:"#fff",marginBottom:6},
 mapPanel:{marginBottom:16,borderRadius:14,overflow:"hidden",backgroundColor:"#091a2b",borderWidth:1,borderColor:"#29435c"},map:{height:220,width:"100%"},mapFallback:{height:190,alignItems:"center",justifyContent:"center",padding:18,backgroundColor:"#0b2033"},mapFallbackTitle:{fontSize:14,color:"#fff",fontWeight:"900",marginBottom:8},mapFallbackText:{fontSize:11,color:"#a9b8ca",lineHeight:17,textAlign:"center",marginBottom:8},mapActions:{flexDirection:"row",justifyContent:"space-between",gap:8,paddingHorizontal:10,paddingTop:9},mapAction:{paddingVertical:8,paddingHorizontal:10,backgroundColor:"#17334a",borderRadius:9},mapActionText:{fontSize:11,color:"#dce8f5",fontWeight:"800"},mapCaption:{fontSize:10,color:"#8fa2b8",lineHeight:15,padding:10},
 settingsIdentity:{flexDirection:"row",alignItems:"center",gap:13,padding:14,backgroundColor:"#0a1b2c",borderRadius:13,marginBottom:14},
 settingsRole:{fontSize:9,color:"#a8e66b",fontWeight:"900",letterSpacing:1,marginTop:5},
 settingsGroup:{fontSize:9,color:"#a8e66b",fontWeight:"900",letterSpacing:1.5,marginTop:18,marginBottom:7},
 settingsRow:{minHeight:66,flexDirection:"row",alignItems:"center",justifyContent:"space-between",paddingVertical:12,borderBottomWidth:1,borderBottomColor:"#203a53"},
 settingsRowText:{flex:1,paddingRight:12},settingsRowTitle:{fontSize:13,color:"#f4f7fb",fontWeight:"800"},settingsRowSub:{fontSize:11,color:"#8fa2b8",lineHeight:17,marginTop:4},settingsArrow:{fontSize:25,color:"#8fa2b8",paddingHorizontal:6},
 settingsBack:{alignSelf:"flex-start",paddingVertical:4,marginBottom:12},settingsDetail:{paddingVertical:13,borderBottomWidth:1,borderBottomColor:"#203a53"},settingsValue:{fontSize:14,color:"#f4f7fb",fontWeight:"700",textTransform:"capitalize"},
 settingsInfo:{padding:13,backgroundColor:"#0a1b2c",borderRadius:11,marginTop:12},signOutRow:{marginTop:22,padding:15,borderRadius:11,borderWidth:1,borderColor:"#713b48",alignItems:"center"},signOutText:{color:"#ff9ba8",fontWeight:"900",fontSize:13},
 tabbar:{height:64,backgroundColor:"#0c2034",borderTopWidth:1,borderTopColor:"#203a53",flexDirection:"row",alignItems:"center",justifyContent:"space-around"},tab:{flex:1,alignItems:"center",padding:12},tabText:{color:"#8294a8",fontSize:12,fontWeight:"700"},tabActive:{color:"#a8e66b"},link:{color:"#a8e66b",fontSize:12,fontWeight:"700",marginTop:14}
});
