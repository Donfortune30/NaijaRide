import type { PoolClient } from "pg";

export type ServiceType = "ride" | "haul";
export type FareQuote = {
  serviceType: ServiceType;
  vehicleCategory: string;
  distanceKm: number;
  billableKm: number;
  baseFareKobo: number;
  distanceFareKobo: number;
  fareKobo: number;
  currency: "NGN";
};

export function distanceInKm(fromLat:number,fromLng:number,toLat:number,toLng:number) {
  const radians=(degrees:number)=>degrees*Math.PI/180;
  const dLat=radians(toLat-fromLat);
  const dLng=radians(toLng-fromLng);
  const a=Math.sin(dLat/2)**2+
    Math.cos(radians(fromLat))*Math.cos(radians(toLat))*Math.sin(dLng/2)**2;
  return 6371*2*Math.atan2(Math.sqrt(a),Math.sqrt(1-a));
}

export async function calculateFare(
  db:Pick<PoolClient,"query">,
  serviceType:ServiceType,
  vehicleCategory:string,
  pickupLat:number,pickupLng:number,destinationLat:number,destinationLng:number
):Promise<FareQuote|null> {
  const result=await db.query(
    `SELECT base_fare_kobo,per_km_kobo,minimum_fare_kobo
     FROM service_pricing
     WHERE service_type=$1 AND vehicle_category=$2 AND is_active=true`,
    [serviceType,vehicleCategory]
  );
  if(!result.rowCount)return null;
  const distanceKm=distanceInKm(pickupLat,pickupLng,destinationLat,destinationLng);
  const billableKm=Math.ceil(distanceKm);
  const baseFareKobo=Number(result.rows[0].base_fare_kobo);
  const distanceFareKobo=billableKm*Number(result.rows[0].per_km_kobo);
  const calculated=baseFareKobo+distanceFareKobo;
  const fareKobo=Math.max(Number(result.rows[0].minimum_fare_kobo),calculated);
  return {serviceType,vehicleCategory,distanceKm:Number(distanceKm.toFixed(2)),billableKm,
    baseFareKobo,distanceFareKobo,fareKobo,currency:"NGN"};
}
