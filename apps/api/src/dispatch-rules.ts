export type RiderCandidate={id:string;latitude:number;longitude:number;serviceArea:string};
export type NearbyRider=RiderCandidate&{pickupDistanceKm:number};

export const MAX_PENDING_RIDER_OFFERS=7;
export const MAX_ACTIVE_RIDER_DELIVERIES=5;
export const MAX_ROUTE_DEVIATION_KM=3;

export type RoutePoint={latitude:number;longitude:number};

function nearestRouteProgress(point:RoutePoint,path:readonly RoutePoint[]):{distanceKm:number;progressKm:number}|null{
  if(path.length<2)return null;
  let best:{distanceKm:number;progressKm:number}|null=null;
  let progressBefore=0;
  for(let index=0;index<path.length-1;index++){
    const start=path[index],end=path[index+1];
    const meanLat=(start.latitude+end.latitude+point.latitude)/3*Math.PI/180;
    const scaleX=111.32*Math.cos(meanLat),scaleY=111.32;
    const dx=(end.longitude-start.longitude)*scaleX,dy=(end.latitude-start.latitude)*scaleY;
    const px=(point.longitude-start.longitude)*scaleX,py=(point.latitude-start.latitude)*scaleY;
    const lengthSquared=dx*dx+dy*dy;
    const fraction=lengthSquared===0?0:Math.max(0,Math.min(1,(px*dx+py*dy)/lengthSquared));
    const projected={latitude:start.latitude+(end.latitude-start.latitude)*fraction,longitude:start.longitude+(end.longitude-start.longitude)*fraction};
    const distanceKm=distanceKmBetween(point,projected);
    const segmentLength=distanceKmBetween(start,end);
    const result={distanceKm,progressKm:progressBefore+segmentLength*fraction};
    if(!best||result.distanceKm<best.distanceKm)best=result;
    progressBefore+=segmentLength;
  }
  return best;
}

const distanceKmBetween=(a:RoutePoint,b:RoutePoint)=>distanceKm(a.latitude,a.longitude,b.latitude,b.longitude);

export function isAlongSameRoute(paths:readonly (readonly RoutePoint[])[],pickup:RoutePoint|null,dropoff:RoutePoint|null,maxDeviationKm=MAX_ROUTE_DEVIATION_KM):boolean{
  if(!pickup||!dropoff||!paths.length||!Number.isFinite(maxDeviationKm)||maxDeviationKm<0)return false;
  return paths.every(path=>{
    const pickupProgress=nearestRouteProgress(pickup,path);
    const dropoffProgress=nearestRouteProgress(dropoff,path);
    return Boolean(pickupProgress&&dropoffProgress&&pickupProgress.distanceKm<=maxDeviationKm&&dropoffProgress.distanceKm<=maxDeviationKm&&dropoffProgress.progressKm>pickupProgress.progressKm);
  });
}

export function ridersWithOfferCapacity<T extends {id:string}>(riders:readonly T[],pendingCounts:ReadonlyMap<string,number>):T[] {
  return riders.filter(rider=>(pendingCounts.get(rider.id)??0)<MAX_PENDING_RIDER_OFFERS);
}

export function selectGlobalDispatchRiders<T extends {id:string}>(riders:T[],previouslyOffered:Set<string>,expiredOffers:Set<string>):T[] {
  const firstOffers=riders.filter(rider=>!previouslyOffered.has(rider.id)&&!expiredOffers.has(rider.id));
  return firstOffers.length?firstOffers:riders.filter(rider=>!previouslyOffered.has(rider.id));
}

export function rankRidersByRoadDistance<T extends {id:string}>(riders:T[],roadDistancesKm:ReadonlyMap<string,number>,maxDistanceKm:number,limit=3):(T&{pickupDistanceKm:number})[] {
  if(!Number.isFinite(maxDistanceKm)||maxDistanceKm<0||!Number.isInteger(limit)||limit<0) return [];
  return riders.flatMap(rider=>{
    const pickupDistanceKm=roadDistancesKm.get(rider.id);
    return pickupDistanceKm!==undefined&&Number.isFinite(pickupDistanceKm)&&pickupDistanceKm>=0&&pickupDistanceKm<=maxDistanceKm?[{...rider,pickupDistanceKm}]:[];
  }).sort((a,b)=>a.pickupDistanceKm-b.pickupDistanceKm).slice(0,limit);
}

export function distanceKm(lat1:number,lon1:number,lat2:number,lon2:number) {
  const rad=(degrees:number)=>degrees*Math.PI/180;
  const dLat=rad(lat2-lat1),dLon=rad(lon2-lon1);
  const a=Math.sin(dLat/2)**2+Math.cos(rad(lat1))*Math.cos(rad(lat2))*Math.sin(dLon/2)**2;
  return 6371*2*Math.atan2(Math.sqrt(a),Math.sqrt(1-a));
}

export function nearestEligibleRiders<T extends RiderCandidate>(riders:T[],pickup:{latitude:number;longitude:number},area:string,alreadyOffered:Set<string>,maxDistanceKm:number,limit=3):(T&{pickupDistanceKm:number})[] {
  const expectedArea=area.trim().toLowerCase();
  if(!Number.isFinite(maxDistanceKm)||maxDistanceKm<0||!Number.isInteger(limit)||limit<0) return [];
  return riders.flatMap(rider=>{
    if(alreadyOffered.has(rider.id))return [];
    const riderArea=rider.serviceArea.trim().toLowerCase();
    if(expectedArea&&(!riderArea||(!expectedArea.includes(riderArea)&&!riderArea.includes(expectedArea))))return [];
    const pickupDistanceKm=distanceKm(rider.latitude,rider.longitude,pickup.latitude,pickup.longitude);
    return Number.isFinite(pickupDistanceKm)&&pickupDistanceKm<=maxDistanceKm?[{...rider,pickupDistanceKm}]:[];
  }).sort((a,b)=>a.pickupDistanceKm-b.pickupDistanceKm).slice(0,limit);
}
