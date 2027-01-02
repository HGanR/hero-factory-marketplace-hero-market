'use client';
import {crossesTrooIdEntrance,resolveTrooIdReturn} from '../../../lib/troo-world/verse-building-entrance';
import {useEffect,useRef,useState} from 'react';
import * as THREE from 'three';
import {attachTrooGarage,canPlaceTrooGarage,type GarageScene} from './troo-garage-scene';
import {GARAGE_BAYS,GARAGE_BOUNDS,GARAGE_STREET_APPROACH,garageVisitPoint,GARAGE_ROADS,GARAGE_WALLS,TROO_GARAGE_SITE,garageContains,garageExitPoint} from '../../../lib/troo-world/troo-garage-geometry';
import {loadPlayerAvatar} from './verse-player-avatar';
import {attachSecurityScene} from './verse-security-scene';
import {createSecurityDispatch,summonSecurity,dismissSecurity,recallSecurity,stepSecurityDispatch,canBoardSentinel,requestSentinelRide,chooseSentinelDestination,requestSentinelExit,securityActive,securityOccupied,securityDoorSolids,type SecurityDispatch} from '../../../lib/troo-world/verse-security-dispatch';
import {createWatchHologram} from './verse-watch-hologram';
import {initialChauffeurState} from '../../../lib/troo-world/verse-chauffeur';
import {
 createChauffeurDoorService,type ChauffeurDoorService
} from './verse-chauffeur-service';
import {
 planChauffeurWalking
} from '../../../lib/troo-world/verse-chauffeur-walking';
import {verseSolids} from '../../../lib/troo-world/verse-navigation';
import {
 beginChauffeurPickup,
 beginChauffeurDestination,
 planChauffeurRequestedExit,
 stepChauffeurDispatch,
 stopChauffeurDispatch,
 type ChauffeurDispatch
} from '../../../lib/troo-world/verse-chauffeur-dispatch';
import {initialPedestrianMotion,stepPedestrianMotion} from '../../../lib/troo-world/verse-pedestrian-motion';
import {defaultAvatar,walkingMotion,MAX_WALKING_AVATAR_BYTES,type AvatarChoice} from '../../../lib/troo-world/verse-avatar-motion';
import {ChevronUp,ChevronDown,ChevronLeft,ChevronRight,Plus,Minus,Settings} from 'lucide-react';
import VerseGraphicsPanel from './VerseGraphicsPanel';
import VerseNavHud from './VerseNavHud';
import {planAutoDrive,startAutoDrive,stepAutoDrive,type AutoPlan,type AutoProgress} from '../../../lib/troo-world/verse-autopilot';
import {createVerseGraphics} from './verse-graphics-engine';
import {GRAPHICS_KEY,GRAPHICS_BUDGETS,graphicsDimensions,graphicsPreset,readGraphics,normalizeGraphics,type GraphicsSettings} from '../../../lib/troo-world/verse-graphics';
import {buildDistrict,applyLocalLighting,loadDistrictMaps,type DistrictMaps} from './district-scene';
import {BLOCKS,EYE_HEIGHT,SPAWN,WALK_SPEED} from '../../../lib/troo-world/district-layout';

import VerseLayoutMap from './VerseLayoutMap';
import VerseDepartures from './VerseDepartures';
import VerseTrooIdInterior from './VerseTrooIdInterior';
import VerseSmartTrustInterior from './VerseSmartTrustInterior';
import VerseNftInterior from './VerseNftInterior';
import VerseRecordingInterior from './VerseRecordingInterior';
import {
 recordingArrival,
 resolveRecordingReturn,
 nearRecordingEntrance,
 crossesRecordingEntrance
} from '../../../lib/troo-world/verse-recording-entrance';
import VerseStadiumInterior from './VerseStadiumInterior';
import VerseAirportInterior from './VerseAirportInterior';
import {
 airportTerminalDoorway,
 airportTerminalArrival,
 crossesAirportTerminalEntrance,
 resolveAirportTerminalReturn
} from '../../../lib/troo-world/verse-airport-terminal';
import {
 crossesVerseStadiumEntrance,
 resolveVerseStadiumReturn,
 verseStadiumDoorway,
 verseStadiumArrival
} from '../../../lib/troo-world/verse-stadium-interior';

import {
 crossesNftEntrance,
 resolveNftReturn,
 nftDoorway,
 nftArrival
} from '../../../lib/troo-world/verse-nft-interior';
import {
 crossesSmartTrustEntrance,
 resolveSmartTrustReturn,
 smartTrustDoorway
} from '../../../lib/troo-world/verse-smart-trust-entrance';
import {beginVerseEntry,finishVerseEntry,rememberVerseEntryFailure} from '../../../lib/troo-world/verse-entry';
import {SERVICE_ENTRANCES,nearbyEntrance} from '../../../lib/troo-world/verse-interactions';
import {assetDisplayName,VERSE_ASSETS,baseAsset,defaultVerseLayout,findPlacement,placementRect,readVerseLayout,validateVerseLayout,type VerseLayout} from '../../../lib/troo-world/verse-layout';
import {buildingName,defaultNames,exportDistrictPlan,parseDistrictPlan,readDistrictPlan,saveDistrictPlan,type BuildingNames} from '../../../lib/troo-world/district-plan';
import {followPose,freshReverseView,stepReverseView,type CameraMode} from '../../../lib/troo-world/district-camera';

import {attachPopulatedExpansion,type PreviewSession} from './expansion-scene';
import {attachVehicleFleet,type Fleet} from './vehicle-fleet';
import {attachTrooImperial} from './troo-imperial-scene';
import {convoyCameraPose,smoothConvoyCamera,type ConvoyCamera} from '../../../lib/troo-world/verse-convoy-camera';
import {personalSuvGarageSpawn,MEMBER_CAR_NAMES,selectMemberCar,inactiveMemberFootprints,nearestMemberCar,memberCarReachable,memberGarageCamera,type MemberCarId,type ParkedMemberCars} from '../../../lib/troo-world/verse-member-fleet';
import {attachPatrolScene,type PatrolScene} from './troo-pd-scene';
import {createPatrolController,stepPatrolController} from '../../../lib/troo-world/troo-pd-controller';
import {DRIVE_START,IMPERIAL_DRIVER_EYE,imperialPassengerCameraPose,driverCameraPose,canDriveAt,canEnterVehicle,stepVehicle,vehicleBoardingPoint,vehicleExit,walkingSolidsWithVehicle,vehicleFootprint,type VehicleState} from '../../../lib/troo-world/verse-vehicle';
import {attachHelicopter,type HelicopterRig} from './helicopter-scene';
import {HELICOPTER_START,CRUISE_CLEARANCE,canEnterHelicopter,helicopterBoardingMessage,helicopterInput,helicopterCameraPose,flightMessage,helicopterExit,helicopterGroundSolid,stepHelicopter,flightTerrain,roofAt,canWalkRoof,type RoofSurface,type FlightTerrain,type HelicopterState} from '../../../lib/troo-world/verse-helicopter';
import {gpsDestinations,routeToBuilding,routeToPin,MAP_PIN_DESTINATION,type GPSRoute} from '../../../lib/troo-world/verse-gps';
import {aircraftViewingPoint,assetArrival,canWalkVerse,moveVerseWalker,verseWalkingHeight} from '../../../lib/troo-world/verse-navigation';
const ORBIT_START={yaw:.45,elevation:1.1,radius:565,x:0,z:3};
type ViewState={x:number;z:number;heading:number;interior:string|null;height?:number};
const startView:ViewState={x:SPAWN.x,z:SPAWN.z,heading:SPAWN.yaw,interior:null};
const supportedKeys=new Set(['w','a','s','d','q','e','arrowup','arrowdown','arrowleft','arrowright','shift','r','f','b',' ']);
export default function DistrictWalkthrough({storageKey,layoutStorageKey,publishedLayout,publishedNames,canDrive=false,canEdit=false,autoEnter=false}:{storageKey?:string;layoutStorageKey?:string;publishedLayout?:VerseLayout;publishedNames?:BuildingNames;canDrive?:boolean;canEdit?:boolean;autoEnter?:boolean}){
 const [layout,setLayout]=useState<VerseLayout>(defaultVerseLayout);

 const [interiorOpen,setInteriorOpen]=useState(false);
 const interiorOpenRef=useRef(false);
 const pedestrianAirborneRef=useRef(false);
 const watchActiveRef=useRef(false);
 const [watchOpen,setWatchOpen]=useState(false);
 const [chauffeurNotice,setChauffeurNotice]=useState('');
 const [securityNotice,setSecurityNotice]=useState('');
 const [convoyView,setConvoyView]=useState(false);
 const convoyViewRef=useRef(false);
 const [sentinelNear,setSentinelNear]=useState(false);
 const [sentinelRidingUI,setSentinelRidingUI]=useState(false);
 const [sentinelReadyUI,setSentinelReadyUI]=useState(false);
 const enterSentinel=useRef<()=>void>(()=>{});
 const sentinelDestination=useRef<(id:string)=>void>(()=>{});
 const sentinelExit=useRef<()=>void>(()=>{});
 const cancelSentinelBoard=useRef<()=>void>(()=>{});
 const [sentinelBoardingUI,setSentinelBoardingUI]=useState(false);
 const [sentinelCancelUI,setSentinelCancelUI]=useState(false);
 const [chauffeuredPassenger,setChauffeuredPassenger]=useState(false);
 const [chauffeurBoardable,setChauffeurBoardable]=useState(false);
 const boardChauffeur=useRef<()=>void>(()=>{});
 const chooseChauffeurDestination=useRef<(id:string)=>void>(()=>{});
 const exitChauffeur=useRef<()=>void>(()=>{});
 const requestChauffeurSafeExit=useRef<()=>void>(()=>{});
 const resumeChauffeurDoorService=useRef<()=>void>(()=>{});
 const [chauffeurServicePaused,setChauffeurServicePaused]=useState(false);
 const [chauffeurRecoveryReady,setChauffeurRecoveryReady]=useState(false);
 const [chauffeurDestinationReady,setChauffeurDestinationReady]=useState(false);
 const [chauffeurDestinationBusy,setChauffeurDestinationBusy]=useState(false);
 const [chauffeurExitReady,setChauffeurExitReady]=useState(false);

 const [chauffeurStopAvailable,setChauffeurStopAvailable]=useState(false);
 const [chauffeurStopPending,setChauffeurStopPending]=useState(false);

 const [chauffeurPickupGuide,setChauffeurPickupGuide]=useState<{
  point:{x:number;z:number};
  distance:number;
  direction:string;
 }|null>(null);
 const watchToggle=useRef<()=>void>(()=>{});
 const watchReset=useRef<()=>void>(()=>{});
 const [interiorBuilding,setInteriorBuilding]=
   useState<'sovereign'|'smart-trust'|'nft'|'recording'|'stadium'|'airport'|null>(null);
 const interiorBuildingRef=
   useRef<'sovereign'|'smart-trust'|'nft'|'recording'|'stadium'|'airport'|null>(null);
 const returnTrooIdRef=useRef<()=>boolean>(()=>false);
 const [interiorExitNotice,setInteriorExitNotice]=useState('');

 function openBuildingInterior(
   building:'sovereign'|'smart-trust'|'nft'|'recording'|'stadium'|'airport'
 ){
   if(!findPlacement(layout,building)?.enabled)return;
   if(interiorOpenRef.current||pedestrianAirborneRef.current||watchActiveRef.current)return;
   setInteriorExitNotice('');
   held.current.clear();
   setHudTarget(null);
   setTravelOpen(false);
   setSettingsOpen(false);
   navOpenRef.current=false;
   setNavOpen(false);
   interiorBuildingRef.current=building;
   setInteriorBuilding(building);
   interiorOpenRef.current=true;
   setInteriorOpen(true);
 }

 function openTrooIdInterior(){
   openBuildingInterior('sovereign');
 }

 function canEnterSmartTrust(){
   if(!running||loading||driving||flying||
      vehicleBusy||mode==='orbit'||
      interiorOpenRef.current||
      view.interior?.startsWith('Rooftop'))
     return false;

   const door=smartTrustDoorway(layout);
   if(!door)return false;

   const dx=view.x-door.threshold.x;
   const dz=view.z-door.threshold.z;

   const forward=dx*door.inward.x+
     dz*door.inward.z;

   const lateral=-dx*door.inward.z+
     dz*door.inward.x;

   return forward>=-3&&forward<=.08&&
     Math.abs(lateral)<=door.halfWidth;
 }

 function enterSmartTrust(){
   if(!canEnterSmartTrust())return;
   openBuildingInterior('smart-trust');
 }

 function canEnterNft(){

   if(!running||loading||driving||flying||
      vehicleBusy||mode==='orbit'||
      interiorOpenRef.current||
      view.interior?.startsWith('Rooftop'))
     return false;

   const door=nftDoorway(layout);

   if(!door)return false;

   const dx=view.x-door.threshold.x;
   const dz=view.z-door.threshold.z;

   const forward=dx*door.inward.x+
     dz*door.inward.z;

   const lateral=-dx*door.inward.z+
     dz*door.inward.x;

   return forward>=-3&&forward<=.08&&
     Math.abs(lateral)<=door.halfWidth;
 }

 function enterNft(){
   if(!canEnterNft())return;
   openBuildingInterior('nft');
 }

 function canEnterRecording(){
   if(!running||loading||driving||flying||
      vehicleBusy||mode==='orbit'||
      interiorOpenRef.current||
      pedestrianAirborneRef.current||
      watchActiveRef.current||
      view.interior?.startsWith('Rooftop'))
     return false;

   return nearRecordingEntrance(
     {x:view.x,z:view.z},layout
   );
 }

 function enterRecording(){
   if(!canEnterRecording())return;
   openBuildingInterior('recording');
 }

 function canEnterStadium(){
   if(!running||loading||driving||flying||
      vehicleBusy||mode==='orbit'||
      interiorOpenRef.current||
      view.interior?.startsWith('Rooftop'))
     return false;

   const door=verseStadiumDoorway(layout);
   if(!door)return false;

   const dx=view.x-door.threshold.x;
   const dz=view.z-door.threshold.z;

   const forward=dx*door.inward.x+
     dz*door.inward.z;

   const lateral=-dx*door.inward.z+
     dz*door.inward.x;

   return forward>=-3&&forward<=.08&&
     Math.abs(lateral)<=door.halfWidth;
 }

 function enterStadium(){
   if(!canEnterStadium())return;
   openBuildingInterior('stadium');
 }

 function canEnterPassengerTerminal(){
   if(!running||loading||driving||flying||
      vehicleBusy||mode==='orbit'||
      interiorOpenRef.current||
      view.interior?.startsWith('Rooftop'))
     return false;

   const door=airportTerminalDoorway(layout);

   if(!door)return false;

   const dx=view.x-door.threshold.x;
   const dz=view.z-door.threshold.z;

   const forward=dx*door.inward.x+
     dz*door.inward.z;

   const lateral=-dx*door.inward.z+
     dz*door.inward.x;

   return forward>=-3&&forward<=.08&&
     Math.abs(lateral)<=door.halfWidth;
 }

 function enterPassengerTerminal(){
   if(!canEnterPassengerTerminal())return;

   openBuildingInterior('airport');
 }

 function enterTrooId(){
   const placement=findPlacement(layout,'sovereign');

   if(!running||loading||driving||flying||vehicleBusy||
      mode==='orbit'||nearTarget!=='sovereign'||
      !placement?.enabled||(placement.scale??1)!==1)
     return;

   openTrooIdInterior();
 }

 function exitTrooId():boolean{
   const building=interiorBuildingRef.current;

   if(!building||!interiorOpenRef.current)
     return false;

   held.current.clear();

   if(!returnTrooIdRef.current()){
     setInteriorExitNotice(
       'The exterior exit is obstructed. Please try again.'
     );
     return false;
   }

   setInteriorExitNotice('');
   interiorOpenRef.current=false;
   setInteriorOpen(false);
   interiorBuildingRef.current=null;
   setInteriorBuilding(null);
   setHudTarget(null);
   setDismissed(building);

   requestAnimationFrame(()=>{
     wake.current();
   });

   return true;
 }
 const [layoutError,setLayoutError]=useState(''),[layoutReady,setLayoutReady]=useState(false);
 const [entryPending,setEntryPending]=useState(autoEnter),[graphicsReady,setGraphicsReady]=useState(false),entryAttempted=useRef(false);
 const [running,setRunning]=useState(false),[loading,setLoading]=useState(false),[failed,setFailed]=useState(''),[view,setView]=useState(startView),[progress,setProgress]=useState('Preparing city…');
 const [mode,setMode]=useState<CameraMode>('orbit'),[names,setNames]=useState<BuildingNames>(defaultNames),[selected,setSelected]=useState('troo-exchange'),[editName,setEditName]=useState('TROO EXCHANGE'),[planNotice,setPlanNotice]=useState(''),[ready,setReady]=useState(false),[importing,setImporting]=useState(false);
 const [driving,setDriving]=useState(false),[vehicleBusy,setVehicleBusy]=useState(false),[vehicleNotice,setVehicleNotice]=useState(''),[car,setCar]=useState<VehicleState>(DRIVE_START),[cockpit,setCockpit]=useState(false),[blocked,setBlocked]=useState(false);
 const [timeLabel,setTimeLabel]=useState('Local time');
 const [settingsOpen,setSettingsOpen]=useState(false),[travelOpen,setTravelOpen]=useState(false),[expanded,setExpanded]=useState(false);
 const [avatarOpen,setAvatarOpen]=useState(false);
 const [avatarCatalogRevision,setAvatarCatalogRevision]=useState(0);
 const [avatarChoices,setAvatarChoices]=useState<AvatarChoice[]>([]),[avatarId,setAvatarId]=useState(''),[avatarCatalogNotice,setAvatarCatalogNotice]=useState(''),[avatarNotice,setAvatarNotice]=useState('');
 const avatarChoiceRef=useRef(''),avatarCatalogLoaded=useRef(false);
 function chooseAvatar(id:string){watchReset.current();avatarChoiceRef.current=id;setAvatarId(id);setAvatarNotice('');held.current.clear();wake.current();}
 useEffect(()=>{
  if((mode!=='third'&&!travelOpen&&!avatarOpen)||avatarCatalogLoaded.current)return;
  const controller=new AbortController();
  setAvatarCatalogNotice('Looking for your Agency characters…');
  void (async()=>{
   try{
    const response=await fetch('/api/troo-world/avatar-catalog',{credentials:'same-origin',cache:'no-store',signal:controller.signal});
    if(controller.signal.aborted)return;
    if(!response.ok){setAvatarCatalogNotice(response.status===401?'Sign in to use your Agency character.':response.status===403?'Your account does not have character access.':'Saved characters are currently unavailable.');return;}
    const data=await response.json();
    if(controller.signal.aborted)return;
    if(!Array.isArray(data.items))throw Error('Invalid catalog');
    const items:AvatarChoice[]=data.items.filter((v:AvatarChoice)=>typeof v?.id==='string'&&typeof v.name==='string'&&Number.isSafeInteger(v.byteLength)&&v.byteLength>0);
    avatarCatalogLoaded.current=true;setAvatarChoices(items);
    const initial=defaultAvatar(items);if(initial&&!avatarChoiceRef.current){avatarChoiceRef.current=initial;setAvatarId(initial);wake.current();}
    setAvatarCatalogNotice(items.length?'':'No finalized characters found in Your Agents.');
   }catch{if(!controller.signal.aborted)setAvatarCatalogNotice('Character catalog could not load. Refresh to retry.');}
  })();
  return()=>controller.abort();
 },[mode,travelOpen,avatarOpen,avatarCatalogRevision]);
 const [graphics,setGraphics]=useState<GraphicsSettings>(()=>graphicsPreset('balanced')),[graphicsNotice,setGraphicsNotice]=useState('');
 const graphicsRef=useRef<GraphicsSettings>(graphics),resizeGraphics=useRef<()=>void>(()=>{});
 const [brightness,setBrightness]=useState(100),[fogDensity,setFogDensity]=useState(35),[freeLook,setFreeLook]=useState(true);
 const visual=useRef({brightness:100,fogDensity:35,freeLook:true}),centerLook=useRef<()=>void>(()=>{}),invalidate=useRef<()=>void>(()=>{});
 const [flightCockpit,setFlightCockpit]=useState(true),flightCockpitRef=useRef(true);
 const [flightStatus,setFlightStatus]=useState(''),[boardable,setBoardable]=useState(false);
 const [flying,setFlying]=useState(false),[aircraft,setAircraft]=useState<HelicopterState>(HELICOPTER_START),[flightNotice,setFlightNotice]=useState('');
 const [hudTarget,setHudTarget]=useState<string|null>(null),[nearTarget,setNearTarget]=useState<string|null>(null),[dismissed,setDismissed]=useState<string|null>(null);
 const [gpsId,setGpsId]=useState(''),[gps,setGps]=useState<GPSRoute|null>(null);
 const [navOpen,setNavOpen]=useState(false),navOpenRef=useRef(false),[pin,setPin]=useState<{x:number;z:number}|undefined>(),pinRef=useRef<{x:number;z:number}|undefined>(undefined);
 const [autoActive,setAutoActive]=useState(false),[autoPending,setAutoPending]=useState(false),[autoNotice,setAutoNotice]=useState('');
 const autoStart=useRef<()=>void>(()=>{}),autoStop=useRef<(reason?:string)=>void>(()=>{});
 function openNavigation(){watchReset.current();held.current.clear();setTravelOpen(false);setSettingsOpen(false);setAvatarOpen(false);navOpenRef.current=true;setNavOpen(true);}
 function closeNavigation(){navOpenRef.current=false;setNavOpen(false);wake.current();}
 function selectDestination(id:string){setAutoNotice('');autoStop.current('Destination changed. Autopilot disengaged.');pinRef.current=undefined;setPin(undefined);gpsRef.current=id;setGpsId(id);refreshGPS.current();}
 function selectPin(p:{x:number;z:number}){if(!driving)return;setAutoNotice('');autoStop.current('Destination changed. Autopilot disengaged.');pinRef.current=p;setPin(p);gpsRef.current=MAP_PIN_DESTINATION;setGpsId(MAP_PIN_DESTINATION);refreshGPS.current();}
 
 const gpsRef=useRef(''),refreshGPS=useRef<()=>void>(()=>{}),goHeli=useRef<()=>void>(()=>{}),goAircraft=useRef<()=>void>(()=>{}),enterHeli=useRef<()=>void>(()=>{}),leaveHeli=useRef<()=>void>(()=>{});
 const [activeCarId,setActiveCarId]=useState<MemberCarId>("suv"),[imperialAvailable,setImperialAvailable]=useState(false),[memberCarNear,setMemberCarNear]=useState(false);
 const [garageStatus,setGarageStatus]=useState<'pending'|'ready'|'blocked'|'failed'>('pending'),[imperialNotice,setImperialNotice]=useState('Not yet loaded.');
 const goGarage=useRef<()=>boolean>(()=>false);
 const cockpitRef=useRef(false),enterCar=useRef<()=>void>(()=>{}),leaveCar=useRef<()=>void>(()=>{}),goCar=useRef<(id?:MemberCarId)=>void>(()=>{});
 const modeRef=useRef<CameraMode>('orbit'),namesRef=useRef<BuildingNames>(names);
 const viewport=useRef<HTMLDivElement>(null),held=useRef(new Set<string>()),reset=useRef<()=>void>(()=>{}),wake=useRef<()=>void>(()=>{}),arrive=useRef<(id:string)=>void>(()=>{}),focus=useRef<(id:string)=>void>(()=>{});
 const touchMovement=useRef(new Set<string>());
 const jumpRequest=useRef(false),runRequest=useRef(false);
 const selectedBlock=BLOCKS.find(b=>b.id===selected),selectedPlacement=findPlacement(layout,selected);
 useEffect(()=>{try{setLayout(publishedLayout?validateVerseLayout(publishedLayout):layoutStorageKey?validateVerseLayout(readVerseLayout(window.localStorage,layoutStorageKey)):defaultVerseLayout());setLayoutError('');}catch(e){setLayoutError(e instanceof Error?e.message:'Saved layout unavailable.');}finally{setLayoutReady(true);}},[layoutStorageKey,publishedLayout]);
 useEffect(()=>{try{if(publishedNames){namesRef.current=publishedNames;setNames(publishedNames);setEditName(publishedNames['troo-exchange']);return;}if(!storageKey){namesRef.current=defaultNames();setNames(namesRef.current);return;}const plan=readDistrictPlan(window.localStorage,storageKey);namesRef.current=plan.names;setNames(plan.names);setEditName(plan.names['troo-exchange']);}catch{setPlanNotice('Saved plan could not be read. Showing default names; restore a valid backup or save new names.');}finally{setReady(true);}},[storageKey,publishedNames]);
 useEffect(()=>{
  const profile=window.matchMedia('(pointer: coarse)').matches||window.innerWidth<768?'mobile':'balanced';
  let next=graphicsPreset(profile);try{next=readGraphics(window.localStorage,profile);}catch{}
  graphicsRef.current=next;setGraphics(next);setGraphicsReady(true);
 },[]);
 function setQuality(value:GraphicsSettings,apply=true){
  const next=normalizeGraphics(value),old=graphicsRef.current.profile;
  graphicsRef.current=next;setGraphics(next);try{window.localStorage.setItem(GRAPHICS_KEY,JSON.stringify(next));}catch{}
  if(apply){if(old!==next.profile)resizeGraphics.current();invalidate.current();}
 }
 function chooseMode(next:CameraMode){watchReset.current();modeRef.current=next;setMode(next);held.current.clear();wake.current();}
 function entryStorage(){try{return window.localStorage;}catch{return undefined;}}
 function startWorld(automatic:boolean){
  if(autoEnter&&!beginVerseEntry(entryStorage(),automatic)){
   const safe=graphicsPreset('mobile');graphicsRef.current=safe;setGraphics(safe);
   setFailed('Automatic 3D entry is paused on this device. Use the city map or choose to enter when safe.');
   setEntryPending(false);return;
  }
  if(automatic){
   const compact=window.matchMedia('(pointer: coarse)').matches||window.innerWidth<768;
   const profile=compact||graphicsRef.current.profile==='mobile'?'mobile':'balanced';
   const next=graphicsRef.current.profile===profile?graphicsRef.current:graphicsPreset(profile);graphicsRef.current=next;setGraphics(next);
  }
  setEntryPending(false);
  setFailed('');setHudTarget(null);setDismissed(null);setNearTarget(null);setView(startView);setDriving(false);setFlying(false);setAircraft(HELICOPTER_START);setFlightNotice('');gpsRef.current='';setGpsId('');setGps(null);setVehicleBusy(false);setCar(DRIVE_START);setChauffeuredPassenger(false);
  setChauffeurBoardable(false);
  setChauffeurDestinationReady(false);
  setChauffeurDestinationBusy(false);
  setChauffeurExitReady(false);
  setChauffeurRecoveryReady(false);
  setChauffeurServicePaused(false);
  setActiveCarId("suv");setImperialAvailable(false);setMemberCarNear(false);setVehicleNotice('');setBlocked(false);chooseMode('first');setGarageStatus('pending');setImperialNotice('Loading TROO Imperial…');setLoading(true);setRunning(true);
 }
 function leaveWorld(){if(autoEnter)finishVerseEntry(entryStorage());setLoading(false);setRunning(false);}
 useEffect(()=>{
  if(!autoEnter||entryAttempted.current||!ready||!layoutReady||!graphicsReady||importing)return;
  entryAttempted.current=true;
  if(layoutError){setEntryPending(false);return;}
  startWorld(true);
  // Startup is intentionally one-shot; exiting or graphics failure must not restart it.
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[autoEnter,ready,layoutReady,graphicsReady,importing,layoutError]);
 function chooseBuilding(id:string){const b=BLOCKS.find(v=>v.id===id);setSelected(id);setEditName(b?buildingName(b,names):baseAsset(id)?.name??'');}
 function storeNames(next:unknown){if(!canEdit||!storageKey)return;try{const plan=saveDistrictPlan(window.localStorage,next,storageKey);namesRef.current=plan.names;setNames(plan.names);setEditName(plan.names[selected]??baseAsset(selected)?.name??'');setPlanNotice('Saved in this browser. Changes appear on the map and on building signs when 3D starts.');}catch(e){setPlanNotice(e instanceof Error?e.message:'Unable to save district plan.');}}
 function downloadPlan(){try{const url=URL.createObjectURL(new Blob([JSON.stringify(exportDistrictPlan(names),null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='troo-verse-meridian-plan.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);setPlanNotice('District plan exported.');}catch{setPlanNotice('Could not export plan.');}}
 async function restorePlan(file:File){if(running||file.size>16_000){setPlanNotice('Exit 3D before restoring; maximum backup size is 16 KB.');return;}setImporting(true);try{const plan=parseDistrictPlan(await file.text());if(window.confirm('Replace the saved building names with this backup?'))storeNames(plan.names);}catch{setPlanNotice('Backup is not a valid Meridian Boulevard plan.');}finally{setImporting(false);}}

 useEffect(()=>{
  if(!running||!viewport.current)return;
  const host=viewport.current;let renderer:THREE.WebGLRenderer|undefined,engine:ReturnType<typeof createVerseGraphics>|undefined,world:ReturnType<typeof buildDistrict>|undefined,maps:DistrictMaps|undefined,expansion:PreviewSession|undefined,fleet:Fleet|undefined,suvFleet:Fleet|undefined,imperialFleet:Fleet|undefined,heli:HelicopterRig|undefined,frame=0,observer:ResizeObserver|undefined,disposed=false,cleanupInput=()=>{};
  setChauffeuredPassenger(false);
  setChauffeurBoardable(false);
  setChauffeurDestinationReady(false);
  setChauffeurDestinationBusy(false);
  setChauffeurExitReady(false);
  setChauffeurRecoveryReady(false);
  setChauffeurServicePaused(false);
  setActiveCarId("suv");setImperialAvailable(false);setMemberCarNear(false);setGarageStatus('pending');setImperialNotice('Loading TROO Imperial…');
  const abort=new AbortController();const keys=held.current;keys.clear();let position={x:SPAWN.x,z:SPAWN.z},yaw=SPAWN.yaw,pitch=-.012,orbit={...ORBIT_START},drag=false,pointerId=-1,lastX=0,lastY=0,startX=0,startY=0,lastRender=0,lastUI=0,dirty=true;
  let vehicle={...DRIVE_START},inVehicle=false,entering=false,doorUntil=0,lastBlocked=false;
  let memberCarId:MemberCarId="suv",parkedMemberCars:ParkedMemberCars={};
  let chauffeurDispatch:ChauffeurDispatch|null=null;
  let chauffeurService:ChauffeurDoorService|null=null;
  let passengerOccupied=false;
  let chauffeurPending=false,chauffeurRequest=0;
  let chauffeurStopRequested=false,lastStopProbe=-Infinity;
  let chauffeurGuideIndex=0;

  setChauffeurStopAvailable(false);
  setChauffeurStopPending(false);
  setChauffeurPickupGuide(null);
  setChauffeurNotice('');
  setSecurityNotice('');
  setSentinelRidingUI(false);setSentinelReadyUI(false);setSentinelNear(false);setSentinelBoardingUI(false);

  const chauffeurBusy=()=>chauffeurPending||chauffeurDispatch!==null;
  let patrol:ReturnType<typeof createPatrolController>=null;
  let patrolScene:PatrolScene|undefined;
  let securityScene:Awaited<
   ReturnType<typeof attachSecurityScene>
  >|undefined;
  let securityEscort:SecurityDispatch|null=null;
  let supportScene:typeof securityScene;
  let supportEscort:SecurityDispatch|null=null;
  let convoyCamera:ConvoyCamera|null=null;
  let convoyDt=.016;
  convoyViewRef.current=false;setConvoyView(false);
  let sentinelRiding=false,sentinelBoarding=false;
  let reverseView=freshReverseView(),reverseFaceOnly=false;
  let securityPending=false;
  let securityRequest=0;


  let garageScene:GarageScene|null=null;
  let autoPlan:AutoPlan|null=null,autoProgress:AutoProgress|null=null,autoRequest=0,autoPreparing=false,currentRoute:GPSRoute|null=null;
  let helicopter={...HELICOPTER_START},inFlight=false,flightDoorUntil=0,lastGPS=0,walkingRoof:RoofSurface|undefined;
  let terrain:FlightTerrain=flightTerrain(layout,walkingSolidsWithVehicle(vehicle,layout));const modelHeights:Record<string,number>={},flightFixtures:{minX:number;maxX:number;minZ:number;maxZ:number}[]=[-1,1].flatMap(side=>[-65,-45,-24,-1,20,43,65].map(z=>({minX:side*6.85-.45,maxX:side*6.85+.45,minZ:z-.45,maxZ:z+.45})));
  const refreshTerrain=()=>{terrain=flightTerrain(layout,[...walkingSolidsWithVehicle(vehicle,layout),...inactiveMemberFootprints(parkedMemberCars),...flightFixtures,...(garageScene?[GARAGE_BOUNDS]:[])],modelHeights);if(garageScene)terrain.obstacles.push({...GARAGE_BOUNDS,height:TROO_GARAGE_SITE.roofHeight});};
  let pedestrian=initialPedestrianMotion();
  let pedestrianRunning=false,pedestrianAirborne=false;
  let jumpMomentum:{x:number;z:number;heading:number}|null=null;
  const clearPedestrian=()=>{
   pedestrian=initialPedestrianMotion();
   jumpMomentum=null;
   pedestrianRunning=false;
   pedestrianAirborne=false;
   pedestrianAirborneRef.current=false;
   touchMovement.current.clear();
   jumpRequest.current=false;
   runRequest.current=false;
  };
  const walkingElevation=(p:{x:number;z:number})=>walkingRoof?.height??verseWalkingHeight(p,layout);
  const canWalk=(p:{x:number;z:number})=>walkingRoof?canWalkRoof(p,walkingRoof,helicopter):canWalkVerse(p,walkSolids());
  let lastAccessCheck=0,checkingAccess=false,lastLighting=-Infinity;let horizon:THREE.Color|undefined,daylight=1,lookYaw=0,lookPitch=0;
  // This is a single-player preview, but every boarding checks the real server session.
  // No local-storage flag or client-supplied identity can grant access.
  async function confirmOperation(){
   if(!canDrive||disposed)return false;
   const controller=new AbortController(),cancel=()=>controller.abort();
   abort.signal.addEventListener('abort',cancel,{once:true});
   const timeout=setTimeout(cancel,7000);
   try{
    const response=await fetch('/api/troo-world/vehicle-access',{credentials:'same-origin',cache:'no-store',signal:controller.signal});
    if(!response.ok)return false;
    const data=await response.json();return !disposed&&data.canOperate===true;
   }catch{return false;}finally{clearTimeout(timeout);abort.signal.removeEventListener('abort',cancel);}
  }
  const actorRect=(p:{x:number;z:number},radius=.55)=>({
   minX:p.x-radius,maxX:p.x+radius,
   minZ:p.z-radius,maxZ:p.z+radius
  });

  const patrolSolids=()=>{
   if(!patrol||!patrolScene)return [];
   return [
    vehicleFootprint(patrol.driving.car),
    ...(!patrol.lifecycle.occupied
      ?[actorRect(patrol.walking.position)]
      :[])
   ];
  };

  const detailSolids=(detail:SecurityDispatch|null)=>detail?[
   vehicleFootprint(detail.car),...securityDoorSolids(detail),
   ...(!securityOccupied(detail)?[actorRect(detail.escort.ace),actorRect(detail.escort.brent)]:[])
  ]:[];
  const securityActorSolids=()=>[...detailSolids(securityEscort),...detailSolids(supportEscort)];

  const memberRoadObstacles=(includeSecurity=true)=>[
   ...(includeSecurity?securityActorSolids():[]),
   ...(garageScene?GARAGE_WALLS:[]),
   ...helicopterGroundSolid(helicopter),
   ...patrolSolids(),
   ...inactiveMemberFootprints(parkedMemberCars)
  ];

  const patrolObstacles=()=>[
   ...securityActorSolids(),
   ...chauffeurActorSolids(),
   ...(garageScene?[GARAGE_BOUNDS]:[]),
   vehicleFootprint(vehicle),
   ...inactiveMemberFootprints(parkedMemberCars),
   ...helicopterGroundSolid(helicopter),
   ...(!inVehicle&&!inFlight&&!walkingRoof&&modeRef.current!=='orbit'
     ?[actorRect(position)]
     :[])
  ];

  const chauffeurActorSolids=()=>{
   const actor=imperialFleet?.chauffeur;

   return actor?.root.visible&&!actor.isSeated()?
    [actorRect({
     x:actor.root.position.x,
     z:actor.root.position.z
    })]:[];
  };

  const walkSolids=(includeSecurity=true)=>[
   ...chauffeurActorSolids(),
   ...walkingSolidsWithVehicle(vehicle,layout),
   ...memberRoadObstacles(includeSecurity)
  ];
  const securityObstacles=(team:"primary"|"support"="primary")=>[
   ...detailSolids(team==="primary"?supportEscort:securityEscort),
   ...memberRoadObstacles(false),
   vehicleFootprint(vehicle),
   ...chauffeurActorSolids()
  ];
  const securityPostPair=()=>garageScene?createSecurityDispatch(layout,[
   ...securityObstacles(),actorRect(position)
  ]):null;

  const reachableMemberCar=(id:MemberCarId,car:VehicleState)=>memberCarReachable(position,car,[
   ...securityActorSolids(),
   ...(garageScene?GARAGE_WALLS:[]),...helicopterGroundSolid(helicopter),...patrolSolids(),
   ...Object.entries({...parkedMemberCars,[memberCarId]:vehicle}).filter(([other])=>other!==id).map(([,p])=>vehicleFootprint(p))
  ]);
  const chooseMemberCar=(id:MemberCarId)=>{
   if(id==='imperial'&&chauffeurBusy())return false;
   if(id===memberCarId)return true;
   const rig=id==='suv'?suvFleet:imperialFleet;
   const next=selectMemberCar(memberCarId,vehicle,parkedMemberCars,id,inVehicle||inFlight||entering);
   if(!rig||!next)return false;
   memberCarId=next.id;vehicle=next.car;parkedMemberCars=next.parked;fleet=rig;
   setActiveCarId(id);setCar({...vehicle});setVehicleNotice('');setBlocked(false);lastBlocked=false;dirty=true;
   return true;
  };
  const recalc=()=>{const id=gpsRef.current;
   const route=autoPlan&&autoProgress?{...autoPlan.route,points:[{x:vehicle.x,z:vehicle.z},...autoPlan.segments.slice(autoProgress.index).map(s=>s.end)],distance:autoProgress.remaining,instruction:'Autopilot · following the checked route'}:inVehicle&&id?(id===MAP_PIN_DESTINATION&&pinRef.current?routeToPin(vehicle,pinRef.current,layout):routeToBuilding(vehicle,id,layout,namesRef.current[id]??assetDisplayName(layout,id))):null;
   currentRoute=route;fleet?.navigation(route);setGps(route);dirty=true;};
  refreshGPS.current=recalc;
  const disengage=(reason='Autopilot disengaged · manual driving available')=>{
   const wasActive=Boolean(autoPlan)||autoPreparing;autoRequest++;autoPreparing=false;autoPlan=null;autoProgress=null;setAutoActive(false);setAutoPending(false);
   if(wasActive){vehicle={...vehicle,speed:0,steer:0};fleet?.pose(vehicle,0);setAutoNotice(reason);setCar({...vehicle});dirty=true;recalc();}
  };
  autoStop.current=()=>{
   if(!passengerOccupied)disengage();
  };
  autoStart.current=()=>{
   if(passengerOccupied)return;
   if(!inVehicle||doorUntil||autoPlan||autoPreparing||!canDrive||!currentRoute||Math.abs(vehicle.speed)>.3)return;
   const request=++autoRequest,id=gpsRef.current;autoPreparing=true;keys.clear();setAutoPending(true);setAutoNotice('Checking membership and planning a collision-free route…');
   void confirmOperation().then(ok=>{
    if(disposed||request!==autoRequest||!inVehicle||id!==gpsRef.current)return;
    autoPreparing=false;setAutoPending(false);if(!ok){setAutoNotice('Approved member access could not be confirmed.');return;}
    recalc();if(!currentRoute)return;
    const planned=planAutoDrive(vehicle,currentRoute,layout,memberRoadObstacles());
    if(!planned){setAutoNotice('No safe automatic route from this position. Reposition manually or choose a different destination.');return;}
    if(!planned.segments.length){setAutoNotice('Already at destination.');return;}
    autoPlan=planned;autoProgress=startAutoDrive(planned);setAutoActive(true);setAutoNotice('Autopilot engaged. Any steering or throttle key takes over.');recalc();closeNavigation();dirty=true;
   }).catch(()=>{if(!disposed&&request===autoRequest){autoPreparing=false;setAutoPending(false);setAutoNotice('Unable to engage autopilot. Manual driving remains available.');}});
  };
  const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(64,1,.12,1000);camera.rotation.order='YXZ';
  let avatar:Awaited<ReturnType<typeof loadPlayerAvatar>>|undefined,requestedAvatar='',avatarAbort:AbortController|undefined;
  let hologram:ReturnType<typeof createWatchHologram>|undefined;
  let watchProgress=0,watchClosing=false;

  const closeWatchImmediately=()=>{
   securityRequest++;
   securityPending=false;

   if(!watchActiveRef.current)return;

   watchActiveRef.current=false;
   watchProgress=0;
   watchClosing=false;

   keys.clear();
   hologram?.hide();
   avatar?.releaseWatch();

   setWatchOpen(false);
   dirty=true;
  };

  watchReset.current=closeWatchImmediately;

  const retractWatch=()=>{
   securityRequest++;
   securityPending=false;

   if(!watchActiveRef.current)return;
   watchClosing=true;
   keys.clear();
   dirty=true;
  };

  const canUseWatch=()=>Boolean(
   avatar&&avatar.root.visible&&
   avatarChoiceRef.current===requestedAvatar&&
   modeRef.current==='third'&&
   !disposed&&!inVehicle&&!inFlight&&!entering&&
   !firstFrame&&!pedestrianAirborne&&
   !interiorOpenRef.current&&!navOpenRef.current
  );

  const imperialPose=()=>memberCarId==='imperial'
   ?vehicle:parkedMemberCars.imperial;

  const chauffeurObstacles=()=>[
   ...securityActorSolids(),
   ...(garageScene?GARAGE_WALLS:[]),
   ...helicopterGroundSolid(helicopter),
   ...patrolSolids(),
   ...Object.entries({
    ...parkedMemberCars,[memberCarId]:vehicle
   }).filter(([id])=>id!=='imperial')
    .map(([,car])=>vehicleFootprint(car))
  ];

  const chauffeurStaticClear=(p:{x:number;z:number})=>
   canWalkVerse(p,[
    ...verseSolids(layout),
    ...chauffeurObstacles()
   ]);

  const chauffeurDynamicClear=(p:{x:number;z:number})=>
   canWalkVerse(p,[
    ...verseSolids(layout),
    ...chauffeurObstacles(),
    ...(inVehicle?[]:[actorRect(position)])
   ]);

  const canSummonImperial=()=>Boolean(
   canDrive&&canUseWatch()&&!walkingRoof&&
   !chauffeurBusy()&&imperialFleet?.chauffeurReady?.()&&
   imperialPose()&&Math.abs(imperialPose()!.speed)<.01
  );

  function applyChauffeurVehicle(dispatch:ChauffeurDispatch,dt:number){
   if(memberCarId==='imperial'){
    vehicle={...dispatch.car};
   }else{
    parkedMemberCars={
     ...parkedMemberCars,imperial:{...dispatch.car}
    };
   }

   imperialFleet?.pose(dispatch.car,dt);
   dirty=true;
  }

  function cancelChauffeur(reason:string){
   chauffeurStopRequested=false;
   setChauffeurStopPending(false);
   setChauffeurPickupGuide(null);
   chauffeurRequest++;
   chauffeurPending=false;

   setChauffeurDestinationReady(false);
   setChauffeurDestinationBusy(false);
   setChauffeurExitReady(false);

   if(chauffeurDispatch){
    const stopped=stopChauffeurDispatch(chauffeurDispatch);
    applyChauffeurVehicle(stopped,0);

    const actor=imperialFleet?.chauffeur;
    const doors=imperialFleet?.imperialDoors;

    if(stopped.lifecycle.passengerOnboard||
       passengerOccupied||
       (chauffeurService&&(
        !actor?.isSeated()||!doors?.allClosed()
       ))
    ){
     // Preserve occupied vehicle and physical driver state.
     chauffeurDispatch={
      ...stopped,
      lifecycle:chauffeurService
       ?chauffeurService.cancel(stopped.car)
       :stopped.lifecycle
     };
    }else{
     actor?.hide();
     chauffeurService=null;
     chauffeurDispatch=null;
    }
   }

   setChauffeurNotice(reason);
   dirty=true;
  }

  const summonImperialFromWatch=()=>{
   if(!watchActiveRef.current||watchClosing||
      watchProgress<1||!canSummonImperial())
    return;

   const request=++chauffeurRequest;
   chauffeurPending=true;
   hologram?.setSummonAvailable(false);
   keys.clear();

   setChauffeurNotice('Confirming chauffeur access…');

   void confirmOperation().then(approved=>{
    if(disposed||request!==chauffeurRequest)return;

    chauffeurPending=false;

    if(!approved){
     setChauffeurNotice('Approved membership required.');
     dirty=true;
     return;
    }

    if(!watchActiveRef.current||watchClosing||
       !canSummonImperial()){
     setChauffeurNotice('Chauffeur request cancelled.');
     dirty=true;
     return;
    }

    const car=imperialPose();
    if(!car)return;

    const dispatch=beginChauffeurPickup(
     initialChauffeurState(),{
      source:'watch',
      approved:true,
      outdoors:true,
      available:true,
      visitor:{...position},
      vehicle:{...car},
      request
     },
     layout,
     chauffeurObstacles(),
     Boolean(garageScene),
     true
    );

    if(!dispatch){
     setChauffeurNotice('No safe pickup route from this location.');
     dirty=true;
     return;
    }

    const actor=imperialFleet?.chauffeur;
    const doors=imperialFleet?.imperialDoors;

    if(!actor||!doors?.allClosed()||!actor.seat(car)){
     setChauffeurNotice('Camille is not ready to depart.');
     dirty=true;
     return;
    }

    chauffeurDispatch=dispatch;
    chauffeurService=null;
    chauffeurGuideIndex=0;
    lastAccessCheck=performance.now();
    retractWatch();

    setChauffeurNotice('Camille is on her way.');
    dirty=true;
   }).catch(()=>{
    if(!disposed&&request===chauffeurRequest){
     cancelChauffeur('Chauffeur request could not be completed.');
    }
   });
  };

  const securityVisitor=()=>({
   x:inVehicle?(sentinelRiding&&securityEscort?securityEscort.car.x:vehicle.x):position.x,
   z:inVehicle?(sentinelRiding&&securityEscort?securityEscort.car.z:vehicle.z):position.z,
   yaw:inVehicle?(sentinelRiding&&securityEscort?securityEscort.car.yaw:vehicle.yaw):yaw+Math.PI,
   faceOnly:reverseFaceOnly,
   grounded:!pedestrianAirborne&&
    !walkingRoof&&!inVehicle&&!inFlight&&!entering&&
    !interiorOpenRef.current&&modeRef.current!=='orbit'
  });

  const securityWatchAvailable=()=>Boolean(
   canDrive&&securityScene&&securityEscort&&
   canUseWatch()&&!walkingRoof&&!securityPending
  );

  const securityWatchAction=()=>{
   if(!securityWatchAvailable()||!securityEscort)
    return 'hidden' as const;

   if(securityEscort.phase==='standby'&&(!supportEscort||supportEscort.phase==='standby'))
    return 'summon' as const;

   if(securityActive(securityEscort)||(supportEscort&&securityActive(supportEscort)))
    return 'dismiss' as const;

   return 'hidden' as const;
  };

  const securityFromWatch=(
   action:'summon'|'dismiss'
  )=>{
   if(!watchActiveRef.current||
      watchClosing||watchProgress<1||
      securityWatchAction()!==action||
      !securityEscort)return;

   const request=++securityRequest;
   const session=securityEscort.requestId;
   const supportSession=supportEscort?.requestId;

   securityPending=true;
   keys.clear();
   dirty=true;

   void confirmOperation().then(approved=>{
    if(disposed||request!==securityRequest)return;

    securityPending=false;
    dirty=true;

    if(!approved||
       !watchActiveRef.current||
       watchClosing||watchProgress<1||
       !securityWatchAvailable()||
       !securityEscort||
       securityEscort.requestId!==session||supportEscort?.requestId!==supportSession)
     return;

    if(securityWatchAction()!==action)return;

    const auth={
     source:'watch' as const,
     approvedMember:true,
     assetsReady:Boolean(securityScene),
     onFoot:securityVisitor().grounded
    };

    const previous=securityEscort;

    securityEscort=action==='summon'
     ?summonSecurity(
       previous,auth,securityVisitor()
      )
     :dismissSecurity(
       previous,auth,session
      );

    const supportBefore=supportEscort;
    if(supportEscort&&supportScene){
     const supportAuth={...auth,assetsReady:true};
     supportEscort=action==='summon'?summonSecurity(supportEscort,supportAuth,securityVisitor()):dismissSecurity(supportEscort,supportAuth,supportSession!);
    }
    if(securityEscort!==previous||supportEscort!==supportBefore){
     setSecurityNotice(action==='summon'?(supportEscort?'Both Sentinel security teams are dispatching.':'Ace and Brent are boarding the Sentinel.'):'Security dismissal confirmed.');
     lastAccessCheck=performance.now();
     retractWatch();
    }

   }).catch(error=>{
    if(disposed||request!==securityRequest)return;

    securityPending=false;
    dirty=true;

    console.warn(
     'TROO Security authorization failed:',error
    );
   });
  };

  const canEnterSentinel=()=>Boolean(canDrive&&securityEscort&&securityScene&&
   !securityPending&&!sentinelBoarding&&!watchActiveRef.current&&!chauffeurBusy()&&
   !inVehicle&&!inFlight&&!entering&&!interiorOpenRef.current&&
   canBoardSentinel(securityEscort,securityVisitor(),layout,securityObstacles()));
  enterSentinel.current=()=>{
   if(!canEnterSentinel()||!securityEscort)return;
   const request=++securityRequest,session=securityEscort.requestId;
   securityPending=true;setVehicleBusy(true);keys.clear();
   void confirmOperation().then(ok=>{
    if(disposed||request!==securityRequest)return;
    securityPending=false;
    if(!ok||!securityEscort||securityEscort.requestId!==session||!canEnterSentinel()){
     setVehicleBusy(false);return;
    }
    const visitor=securityVisitor();
    const next=requestSentinelRide(securityEscort,true,visitor,layout,securityObstacles());
    if(next===securityEscort){setVehicleBusy(false);return;}
    securityEscort=next;
    if(supportEscort&&supportScene&&supportEscort.phase==='standby')supportEscort=summonSecurity(supportEscort,{source:'watch',approvedMember:true,assetsReady:true,onFoot:visitor.grounded},visitor);
    sentinelBoarding=true;entering=true;
    setSentinelBoardingUI(true);setSentinelCancelUI(true);setSentinelNear(false);
    setSecurityNotice('Ace and Brent are preparing your rear seat.');
    lastAccessCheck=performance.now();clearPedestrian();keys.clear();dirty=true;
   }).catch(()=>{if(!disposed&&request===securityRequest){securityPending=false;setVehicleBusy(false);dirty=true;}});
  };
  cancelSentinelBoard.current=()=>{
   if(!sentinelBoarding||!securityEscort||securityEscort.phase!=='boarding')return;
   securityEscort=recallSecurity(securityEscort);if(supportEscort)supportEscort=recallSecurity(supportEscort);sentinelBoarding=false;entering=false;
   setSentinelBoardingUI(false);setSentinelCancelUI(false);setVehicleBusy(false);dirty=true;
  };
  sentinelDestination.current=id=>{
   if(!sentinelRiding||!securityEscort||securityEscort.phase!=='ride-ready'||securityPending||
      !gpsDestinations(layout,namesRef.current).some(d=>d.id===id))return;
   const request=++securityRequest,session=securityEscort.requestId;
   securityPending=true;
   void confirmOperation().then(ok=>{
    if(disposed||request!==securityRequest)return;
    securityPending=false;
    if(!ok||!sentinelRiding||!securityEscort||securityEscort.requestId!==session)return;
    const next=chooseSentinelDestination(securityEscort,id,layout,securityObstacles());
    if(next===securityEscort){setSecurityNotice('No verified route and safe rear exit to that destination. Choose another.');return;}
    securityEscort=next;setSentinelReadyUI(false);setSecurityNotice('Ace is driving you to your destination.');dirty=true;
   }).catch(()=>{if(!disposed&&request===securityRequest){securityPending=false;dirty=true;}});
  };
  sentinelExit.current=()=>{
   if(!sentinelRiding||!securityEscort)return;
   const next=requestSentinelExit(securityEscort,layout,securityObstacles());
   if(next===securityEscort){setSecurityNotice('Waiting for a safe rear door clearance.');return;}
   securityEscort=next;setSentinelReadyUI(false);
   setSecurityNotice(next.phase==='ride-driving'?'Ace is looking for the next clear stop for your safe exit.':'Opening your rear passenger door.');
   dirty=true;
  };
  const updateSecurityEscort=(dt:number)=>{
   if(!securityScene||!securityEscort||
      securityEscort.phase==='standby'||
      !Number.isFinite(dt)||dt<=0)return;

   try{
    const before=securityEscort;
    securityEscort=stepSecurityDispatch(
     before,securityVisitor(),dt,layout,securityObstacles(),inVehicle&&!sentinelRiding&&!inFlight?vehicle:null
    );
    if(sentinelBoarding)setSentinelCancelUI(securityEscort.phase==='boarding');
    if(sentinelBoarding&&securityEscort.phase==='ride-ready'){
     sentinelBoarding=false;sentinelRiding=true;entering=false;inVehicle=true;passengerOccupied=true;
     setSentinelBoardingUI(false);setSentinelCancelUI(false);setSentinelRidingUI(true);setSentinelReadyUI(true);setVehicleBusy(false);
     setChauffeuredPassenger(true);setDriving(true);setCockpit(true);cockpitRef.current=true;
     lookYaw=lookPitch=0;keys.clear();clearPedestrian();
    }
    if(sentinelRiding&&before.phase==='ride-exit'&&!securityEscort.ride&&before.ride){
     position={...before.ride.point};yaw=securityEscort.car.yaw;pitch=0;lookYaw=lookPitch=0;
     sentinelRiding=false;inVehicle=false;passengerOccupied=false;
     setSentinelRidingUI(false);setSentinelReadyUI(false);setChauffeuredPassenger(false);
     setDriving(false);setCockpit(false);cockpitRef.current=false;clearPedestrian();keys.clear();
    }
    if(sentinelRiding)setSentinelReadyUI(securityEscort.phase==='ride-ready'&&!securityEscort.cancelled);
    if(sentinelBoarding&&!securityEscort.ride){
     sentinelBoarding=false;entering=false;setSentinelBoardingUI(false);setSentinelCancelUI(false);setVehicleBusy(false);
    }
    if(before.phase!==securityEscort.phase||Boolean(before.retry)!==Boolean(securityEscort.retry)){
     const messages:Record<SecurityDispatch['phase'],string>={
      standby:'',boarding:'Ace and Brent are boarding the Sentinel.',
      entering:'Security is boarding the Sentinel.',outbound:'Sentinel en route to you.',
      exiting:'Sentinel arrived. Ace and Brent are exiting.',
      escorting:'Ace and Brent are escorting you.',recall:'Security is returning to the Sentinel.',
      returning:'Sentinel returning to headquarters.',unloading:'Sentinel is back at headquarters.',
      convoy:'Sentinel is shadowing your vehicle.', 'ride-board':'Opening the rear passenger door.',
      'ride-ready':'Ace and Brent are ready for your destination.',
      'ride-driving':'Ace is driving. Brent is riding in the front seat.',
      'ride-exit':'Opening your rear passenger door.'
     };
     setSecurityNotice(securityEscort.retry?'Sentinel waiting for a clear route…':messages[securityEscort.phase]);
    }
    securityScene.pose(securityEscort,p=>verseWalkingHeight(p,layout),dt);
    dirty=true;

   }catch(error){
    console.warn(
     'TROO Security movement stopped safely:',error
    );

    securityRequest++;
    securityPending=false;
    if(sentinelRiding||sentinelBoarding){fail('Sentinel service stopped. Reopen the walking preview.');return;}

    securityScene.dispose();
    securityScene=undefined;
    securityEscort=null;
    if(supportEscort)supportEscort=recallSecurity(supportEscort);
    setSecurityNotice('Security unavailable.');

    hologram?.setSecurityAction('hidden');
    dirty=true;
   }
  };

  const updateSupportEscort=(dt:number)=>{
   if(!supportScene||!supportEscort||supportEscort.phase==='standby'||dt<=0)return;
   try{
    const lead=inVehicle&&!inFlight?(sentinelRiding?securityEscort?.car??null:vehicle):null;
    // Let primary clear the shared garage aisle before the support vehicle departs.
    if(!supportEscort.cancelled&&supportEscort.phase==='boarding'&&garageContains(supportEscort.car)&&securityEscort&&securityActive(securityEscort)&&garageContains(securityEscort.car)&&!sentinelRiding)return;
    supportEscort=stepSecurityDispatch(supportEscort,securityVisitor(),dt,layout,securityObstacles('support'),lead);
    supportScene.pose(supportEscort,p=>verseWalkingHeight(p,layout),dt);dirty=true;
   }catch(error){console.warn('Support security unavailable:',error);supportScene.dispose();supportScene=undefined;supportEscort=null;setSecurityNotice('Support security unavailable. Primary security remains active.');}
  };

  const openDashboardFromWatch=()=>{
   if(!watchActiveRef.current||watchClosing||
      watchProgress<1||!canUseWatch())return;

   closeWatchImmediately();
   window.location.assign('/dashboard');
  };

  function syncAvatar(visible:boolean,dt:number,before:{x:number;z:number}){
   // Camille occupies the driver seat, never the passenger avatar.
   if(passengerOccupied){
    if(avatar?.root.visible){
     avatar.root.visible=false;
     dirty=true;
    }
    return;
   }
   const selected=avatarChoiceRef.current;
   if(requestedAvatar&&selected!==requestedAvatar){avatarAbort?.abort();avatar?.dispose();avatar=undefined;requestedAvatar='';dirty=true;}
   if((visible||inVehicle)&&selected&&selected!==requestedAvatar){
    requestedAvatar=selected;
    const controller=new AbortController();avatarAbort=controller;
    setAvatarNotice('Restoring selected Agency character…');
    void loadPlayerAvatar(selected,controller.signal).then(model=>{
     if(disposed||controller.signal.aborted||avatarChoiceRef.current!==selected){model.dispose();return;}
     avatar=model;scene.add(model.root);dirty=true;
     setAvatarNotice(model.animated?(model.driverSupported?'Character loaded.':'Character loaded; this rig has no supported seated driving pose.'):'Character loaded; locomotion clips were not found.');
    }).catch(error=>{if(!disposed&&!controller.signal.aborted){setAvatarNotice(error instanceof Error?error.message:'Character could not load.');dirty=true;}});
   }
   if(avatar){
    if(inVehicle&&selected===requestedAvatar){if(memberCarId==="imperial"){if(avatar.root.visible){avatar.root.visible=false;dirty=true;}return;}if(avatar.drive(vehicle.x,vehicle.z,vehicle.yaw,vehicle.steer,cockpitRef.current))dirty=true;return;}
     const show=visible&&selected===requestedAvatar;
    if(!show){if(avatar.root.visible){avatar.root.visible=false;dirty=true;}return;}
    const {heading,motion}=walkingMotion(before,position,yaw,pedestrianRunning);
    if(avatar.pose(position.x,walkingElevation(position)+pedestrian.height,position.z,jumpMomentum?.heading??heading,
     pedestrianAirborne?'jump':motion,dt,true,
     pedestrian.velocity))dirty=true;
   }
  }
  const canBoardChauffeur=(preparing=false)=>{
   const service=chauffeurService;
   const dispatch=chauffeurDispatch;
   const car=imperialPose();

   if(!service||!dispatch||!car||!imperialFleet||
      disposed||!canDrive||inVehicle||inFlight||
      passengerOccupied||pedestrianAirborne||
      walkingRoof||watchActiveRef.current||
      interiorOpenRef.current||
      modeRef.current==='orbit'||
      (entering&&!preparing))
    return false;

   if(!service.canBoard(car,position))
    return false;

   const target=service.plan.passengerBoarding;
   const solids=walkSolids();

   for(let i=0;i<=8;i++){
    const t=i/8;
    const point={
     x:position.x+(target.x-position.x)*t,
     z:position.z+(target.z-position.z)*t
    };

    if(!canWalkVerse(point,solids))
     return false;
   }

   return true;
  };

  const canChooseChauffeurDestination=(preparing=false)=>
   Boolean(
    !disposed&&canDrive&&inVehicle&&passengerOccupied&&
    memberCarId==='imperial'&&!entering&&
    (!chauffeurPending||preparing)&&
    chauffeurDispatch?.lifecycle.passengerOnboard&&
    (
     (chauffeurDispatch.lifecycle.phase==='awaiting-destination'&&
      chauffeurService?.phase()==='done')||
     (chauffeurDispatch.lifecycle.phase==='blocked'&&
      (!chauffeurService||
       chauffeurService.phase()==='blocked'))
    )&&
    imperialFleet?.chauffeur?.isSeated()&&
    imperialFleet?.imperialDoors?.allClosed()&&
    Math.abs(vehicle.speed)<.01
   );

  const canResumeChauffeurService=()=>{
   const car=imperialPose();

   return Boolean(
    !disposed&&canDrive&&!entering&&!inFlight&&
    !interiorOpenRef.current&&!watchActiveRef.current&&
    chauffeurDispatch&&car&&
    chauffeurService?.canResume(car)
   );
  };

  const canExitChauffeur=()=>{
   const service=chauffeurService;

   return Boolean(
    !disposed&&inVehicle&&passengerOccupied&&
    memberCarId==='imperial'&&!entering&&
    chauffeurDispatch?.lifecycle.phase==='awaiting-exit'&&
    service?.canExit(vehicle)&&
    canWalkVerse(
     service.plan.passengerBoarding,
     walkSolids()
    )
   );
  };

  const canRequestChauffeurExit=()=>Boolean(
   !disposed&&canDrive&&inVehicle&&passengerOccupied&&
   memberCarId==='imperial'&&!entering&&!chauffeurPending&&
   chauffeurDispatch?.lifecycle.passengerOnboard&&
   [
    'driving-destination',
    'awaiting-destination',
    'blocked'
   ].includes(chauffeurDispatch.lifecycle.phase)&&
   imperialFleet?.chauffeur?.isSeated()&&
   imperialFleet?.imperialDoors?.allClosed()&&
   (
    !chauffeurService||
    chauffeurService.phase()==='done'||
    chauffeurService.phase()==='blocked'
   )
  );

  function prepareChauffeurRequestedExit(){
   if(!canRequestChauffeurExit()||!chauffeurDispatch)
    return false;

   const actor=imperialFleet?.chauffeur;
   const doors=imperialFleet?.imperialDoors;

   if(!actor?.isSeated()||!doors?.allClosed())
    return false;

   const planned=planChauffeurRequestedExit(
    chauffeurDispatch,layout,chauffeurObstacles()
   );

   if(!planned?.service)return false;

   const service=createChauffeurDoorService(
    planned.lifecycle,planned.service,actor,doors
   );

   if(!service)return false;

   chauffeurStopRequested=false;
   setChauffeurStopPending(false);

   chauffeurDispatch=planned;
   chauffeurService=service;

   applyChauffeurVehicle(planned,0);

   setChauffeurDestinationReady(false);
   setChauffeurDestinationBusy(false);
   setChauffeurRecoveryReady(false);
   setChauffeurServicePaused(false);
   setChauffeurExitReady(false);

   gpsRef.current='';
   pinRef.current=undefined;
   currentRoute=null;

   setGpsId('');
   setPin(undefined);
   setGps(null);
   fleet?.navigation(null);

   keys.clear();

   setChauffeurNotice(
    'Camille has stopped and is preparing your rear passenger door.'
   );

   dirty=true;
   return true;
  }

  function updateChauffeurPickupGuide(){
   const service=chauffeurDispatch;

   if(inVehicle||inFlight||!service||
      ![
       'driving-pickup','parked-pickup',
       'walking-to-door','opening-door',
       'awaiting-passenger'
      ].includes(service.lifecycle.phase)){
    setChauffeurPickupGuide(null);
    return;
   }

   const boarding=chauffeurService?.plan.passengerBoarding
    ??service.boarding;

   const points=[
    ...(service.walkingPath??[]).slice(1,-1),
    boarding
   ];

   chauffeurGuideIndex=Math.min(
    chauffeurGuideIndex,points.length-1
   );

   for(let i=chauffeurGuideIndex;i<points.length-1;i++){
    const p=points[i];

    if(Math.hypot(p.x-position.x,p.z-position.z)<1.8)
     chauffeurGuideIndex=i+1;
   }

   const point=points[chauffeurGuideIndex];
   const dx=point.x-position.x;
   const dz=point.z-position.z;

   const directions=[
    'N','NE','E','SE','S','SW','W','NW'
   ];

   const index=(
    Math.round(Math.atan2(dx,-dz)/(Math.PI/4))+8
   )%8;

   setChauffeurPickupGuide({
    point:{...point},
    distance:Math.ceil(Math.hypot(dx,dz)),
    direction:directions[index]
   });
  }

  const updateUI=()=>{
   setChauffeurStopAvailable(canRequestChauffeurExit());
   updateChauffeurPickupGuide();

   setChauffeurBoardable(canBoardChauffeur());
   setChauffeurDestinationReady(
    canChooseChauffeurDestination()
   );

   setChauffeurRecoveryReady(
    canChooseChauffeurDestination()&&
    chauffeurDispatch?.lifecycle.phase==='blocked'
   );
   setChauffeurExitReady(canExitChauffeur());

   setChauffeurServicePaused(
    canResumeChauffeurService()
   );
   const mayBoard=!chauffeurBusy()&&!inVehicle&&!inFlight&&!entering&&!pedestrianAirborne&&!walkingRoof&&modeRef.current!=='orbit';
   if(mayBoard){const nearest=nearestMemberCar(position,memberCarId,vehicle,parkedMemberCars,reachableMemberCar);if(nearest)chooseMemberCar(nearest);}
   setMemberCarNear(mayBoard&&reachableMemberCar(memberCarId,vehicle));
   setSentinelNear(canEnterSentinel());
   const displayedCar=sentinelRiding&&securityEscort?securityEscort.car:vehicle;
   setFlightStatus(flightMessage(helicopter,terrain));setBoardable(canEnterHelicopter(position,helicopter,canDrive,terrain,walkingRoof?.height??0));setNearTarget(!inVehicle&&!inFlight&&modeRef.current!=='orbit'?(canEnterHelicopter(position,helicopter,true,terrain,walkingRoof?.height??0)?'helicopter':nearbyEntrance(position,layout)):null);setCar({...displayedCar});setAircraft({...helicopter});const b=BLOCKS.find(b=>{if(!b.interior)return false;const p=findPlacement(layout,b.id),r=placementRect(p);return p.enabled&&position.x>r.minX+.35&&position.x<r.maxX-.35&&position.z>r.minZ+.35&&position.z<r.maxZ-.35;});setView(inFlight?{x:helicopter.x,z:helicopter.z,heading:helicopter.yaw+Math.PI,interior:null}:inVehicle?{x:displayedCar.x,z:displayedCar.z,heading:displayedCar.yaw+Math.PI,interior:null}:{x:position.x,z:position.z,heading:yaw,interior:walkingRoof?'Rooftop · '+baseAsset(walkingRoof.id)?.name:b?buildingName(b,namesRef.current):null});};
  const render=()=>{if(disposed||!renderer||interiorOpenRef.current)return;
   if(inFlight){
    if(flightCockpitRef.current){const p=helicopterCameraPose(helicopter);camera.position.set(p.x,p.y,p.z);camera.lookAt(p.targetX,p.targetY,p.targetZ);}else{const dx=Math.sin(helicopter.yaw),dz=Math.cos(helicopter.yaw);camera.position.set(helicopter.x-dx*18,helicopter.altitude+10,helicopter.z-dz*18);camera.lookAt(helicopter.x+dx*6,helicopter.altitude-2,helicopter.z+dz*6);}
   }else if(inVehicle&&passengerOccupied&&convoyViewRef.current){
    const lead=sentinelRiding&&securityEscort?securityEscort.car:vehicle;
    const followers=[...(securityEscort&&!sentinelRiding&&securityActive(securityEscort)?[securityEscort.car]:[]),...(supportEscort&&securityActive(supportEscort)?[supportEscort.car]:[])];
    fleet?.cockpit?.(false);
    convoyCamera=smoothConvoyCamera(convoyCamera,convoyCameraPose(lead,followers),convoyDt);
    const {eye,target}=convoyCamera;camera.position.set(eye.x,eye.y,eye.z);camera.lookAt(target.x,target.y,target.z);
   }else if(sentinelRiding&&securityEscort){
    convoyCamera=null;
    const p=driverCameraPose(securityEscort.car,{x:-.46,y:1.49,z:-.70,pitch:0});
    camera.position.set(p.x,p.y,p.z);camera.lookAt(p.targetX+.24*Math.cos(securityEscort.car.yaw),p.targetY,p.targetZ-.24*Math.sin(securityEscort.car.yaw));
   }else if(inVehicle){
    convoyCamera=null;
    if(passengerOccupied){
     fleet?.cockpit?.(true);
    }else{
     fleet?.cockpit?.(cockpitRef.current);
    }
    const direction=new THREE.Vector3(Math.sin(vehicle.yaw),0,Math.cos(vehicle.yaw));
    if(passengerOccupied){
     const p=imperialPassengerCameraPose(vehicle);
     camera.position.set(p.x,p.y,p.z);
     camera.lookAt(p.targetX,p.targetY,p.targetZ);
    }else if(cockpitRef.current){const p=driverCameraPose(
     vehicle,
     memberCarId==='imperial'?IMPERIAL_DRIVER_EYE:undefined
    );camera.position.set(p.x,p.y,p.z);camera.lookAt(p.targetX,p.targetY,p.targetZ);}
    else{const garageCamera=garageScene?memberGarageCamera(vehicle):null;
     if(garageCamera){camera.position.set(garageCamera.x,garageCamera.y,garageCamera.z);camera.lookAt(garageCamera.targetX,garageCamera.targetY,garageCamera.targetZ);}
     else{camera.position.set(vehicle.x-direction.x*7,3.65,vehicle.z-direction.z*7);camera.lookAt(vehicle.x+direction.x*2,1.3,vehicle.z+direction.z*2);}
    }
   }else if(modeRef.current==='orbit'){const horiz=orbit.radius*Math.cos(orbit.elevation);camera.position.set(orbit.x+Math.sin(orbit.yaw)*horiz,orbit.radius*Math.sin(orbit.elevation),orbit.z+Math.cos(orbit.yaw)*horiz);camera.lookAt(orbit.x,4,orbit.z);}
   else if(modeRef.current==='third'){const p=followPose(position,reverseView.cameraYaw??yaw,pitch,canWalk,p=>walkingElevation(p)+pedestrian.height);camera.position.set(p.x,p.y,p.z);camera.lookAt(p.targetX,p.targetY,p.targetZ);}
   else {camera.position.set(position.x,EYE_HEIGHT+walkingElevation(position),position.z);camera.rotation.set(pitch,yaw,0,'YXZ');}
   if(visual.current.freeLook&&(inFlight||inVehicle)&&!(passengerOccupied&&convoyViewRef.current)){camera.rotateY(lookYaw);camera.rotateX(lookPitch);}
   // Slightly wider cockpit framing keeps the steering rim and GPS in view without moving the driver eye.
   const desiredFov=inVehicle&&passengerOccupied&&convoyViewRef.current?(camera.aspect<1?82:72):inVehicle&&cockpitRef.current?(camera.aspect<1?80:72):(camera.aspect<1?75:64);if(camera.fov!==desiredFov){camera.fov=desiredFov;camera.updateProjectionMatrix();}
   if(watchActiveRef.current&&avatar&&hologram){
    hologram.setSummonAvailable(canSummonImperial());
    hologram.setSecurityAction(securityWatchAction());
    hologram.update(
     avatar.watchOrigin(),
     camera,
     Math.max(0,(watchProgress-.55)/.45)
    );
   }
   renderer.toneMappingExposure=(1.06+.16*(1-daylight))*visual.current.brightness/100;
   const lightingCar=sentinelRiding&&securityEscort?securityEscort.car:vehicle;
   const lightingTransition=expansion?.updateView(inFlight?helicopter.x:inVehicle?lightingCar.x:position.x,inFlight?helicopter.z:inVehicle?lightingCar.z:position.z,inFlight&&helicopter.altitude>=CRUISE_CLEARANCE||!inFlight&&!inVehicle&&modeRef.current==='orbit');if(horizon&&scene.fog){scene.fog.color.copy(horizon);if(scene.fog instanceof THREE.Fog){const wide=inFlight&&helicopter.altitude>=CRUISE_CLEARANCE||!inFlight&&!inVehicle&&modeRef.current==='orbit',f=visual.current.fogDensity;scene.fog.near=f===0?950:Math.max(24,(wide?260:118)+(35-f)*2);scene.fog.far=f===0?1000:Math.max(scene.fog.near+40,(wide?700:220)+(35-f)*4);}}
   const anchor=inFlight?helicopter:sentinelRiding&&securityEscort?securityEscort.car:inVehicle?vehicle:position,overview=inFlight&&helicopter.altitude>=CRUISE_CLEARANCE||!inFlight&&!inVehicle&&modeRef.current==='orbit';
   expansion?.updateCoast(daylight,horizon??new THREE.Color('#142749'),performance.now()/1000);engine?.render(graphicsRef.current,daylight,anchor,overview);dirty=Boolean(lightingTransition)||overview||anchor.x>100;};
  wake.current=()=>{dirty=true;drag=false;pointerId=-1;};centerLook.current=()=>{lookYaw=lookPitch=0;pitch=0;reverseView=freshReverseView();reverseFaceOnly=false;dirty=true;};invalidate.current=()=>{dirty=true;};
  let firstFrame=true,entryFailed=false;
   const fail=(message:string,graphicsFailure=false)=>{if(!disposed){entryFailed=true;if(autoEnter&&graphicsFailure){rememberVerseEntryFailure(entryStorage());const safe=graphicsPreset('mobile');graphicsRef.current=safe;setGraphics(safe);}keys.clear();setLoading(false);setFailed(message);setRunning(false);}};
  setLoading(true);setProgress('Loading district materials…');
  async function start(){
  try{
   maps=await loadDistrictMaps();
   if(disposed){Object.values(maps).forEach(t=>t.dispose());maps=undefined;return;}
   const districtMaps=maps;world=buildDistrict(scene,districtMaps,namesRef.current,false,false,layout);maps=undefined;
   const loaded=await attachPopulatedExpansion(scene,abort.signal,message=>{if(!disposed)setProgress(message);},districtMaps,layout,canPlaceTrooGarage(layout)?GARAGE_ROADS:[]);
   if(disposed){loaded.dispose();return;}expansion=loaded;
   setProgress('Loading TROO Garage near TROO ID…');
   try{const garage=await attachTrooGarage(scene,layout,abort.signal);if(disposed){garage?.dispose();return;}garageScene=garage;setGarageStatus(garage?'ready':'blocked');if(!garage)setImperialNotice('Unavailable: published garage site is obstructed.');}catch(error){if(disposed)return;setGarageStatus('failed');setImperialNotice('Unavailable: garage model could not load.');console.warn('TROO Garage unavailable:',error);}
   scene.updateMatrixWorld(true);scene.traverse(o=>{if(o instanceof THREE.InstancedMesh&&/TROO expansion street lamp poles|TROO street sign poles/.test(o.name)){const matrix=new THREE.Matrix4(),v=new THREE.Vector3();for(let i=0;i<o.count;i++){o.getMatrixAt(i,matrix);v.setFromMatrixPosition(matrix).applyMatrix4(o.matrixWorld);flightFixtures.push({minX:v.x-.45,maxX:v.x+.45,minZ:v.z-.45,maxZ:v.z+.45});}}if(typeof o.userData.verseAssetId==='string'){const b=new THREE.Box3().setFromObject(o);if(Number.isFinite(b.max.y))modelHeights[o.userData.verseAssetId]=b.max.y;}});refreshTerrain();
   setProgress('Loading the original luxury SUV fleet…');
   const cars=await attachVehicleFleet(scene,abort.signal);if(disposed){cars.dispose();return;}fleet=cars;suvFleet=cars;
   if(garageScene){
    const suvSpawn=personalSuvGarageSpawn([...memberRoadObstacles(),actorRect(position)]);
    if(suvSpawn){vehicle=suvSpawn;cars.pose(vehicle,0);setCar({...vehicle});refreshTerrain();}
    setProgress('Preparing the TROO Imperial…');
    try{const spawn={...GARAGE_BAYS[7].pose};
     if(!canDriveAt(spawn,[],[...memberRoadObstacles(),vehicleFootprint(vehicle)],GARAGE_ROADS))throw Error('Imperial parking bay obstructed.');
     const imperial=await attachTrooImperial(scene,spawn,abort.signal);
     if(disposed){imperial.dispose();return;}
     imperialFleet=imperial;parkedMemberCars.imperial=spawn;setImperialAvailable(true);setImperialNotice('Ready · initially parked in bay TG-08.');refreshTerrain();
    }catch(error){if(disposed)return;setImperialNotice('Unavailable: Imperial model or parking bay could not initialize.');console.warn('TROO Imperial unavailable:',error);}
   }
   setProgress('Preparing airport helicopter…');const aircraftRig=await attachHelicopter(scene,abort.signal);if(disposed){aircraftRig.dispose();return;}heli=aircraftRig;

   setProgress('Preparing TROO PD autonomous patrol…');

   try{
    patrol=createPatrolController(layout,patrolObstacles());

    if(patrol){
     const loadedPatrol=await attachPatrolScene(scene,abort.signal);

     if(disposed){
      loadedPatrol.dispose();
      return;
     }

     patrolScene=loadedPatrol;
    }else{
     console.warn('TROO PD: no clear patrol spawn available.');
    }
   }catch(error){
    patrolScene?.dispose();
    patrolScene=undefined;
    patrol=null;

    if(disposed)return;

    console.warn('TROO PD patrol unavailable:',error);
   }
   setProgress('Preparing TROO Security detail…');

   try{
    const posts=securityPostPair();

    if(posts){
     const detail=await attachSecurityScene(
      scene,abort.signal
     );

     if(disposed){
      detail.dispose();
      return;
     }

     securityScene=detail;
     securityEscort=posts;

     detail.pose(
      posts,
      p=>verseWalkingHeight(p,layout),
      0
     );

     dirty=true;
    }else{
     console.warn(
      'TROO Security: no clear garage posts available.'
     );
    }
   }catch(error){
    securityScene?.dispose();
    securityScene=undefined;
    securityEscort=null;

    if(disposed)return;

    console.warn('TROO Security unavailable:',error);
   }

   if(securityEscort){
    try{
     const posts=createSecurityDispatch(layout,[...securityObstacles('support'),actorRect(position)],'support');
     if(!posts)throw Error('No clear secondary garage bay.');
     const detail=await attachSecurityScene(scene,abort.signal,'support');
     if(disposed){detail.dispose();return;}
     supportScene=detail;supportEscort=posts;detail.pose(posts,p=>verseWalkingHeight(p,layout),0);dirty=true;
    }catch(error){supportScene?.dispose();supportScene=undefined;supportEscort=null;if(disposed)return;console.warn('Support security unavailable:',error);}
   }

   renderer=new THREE.WebGLRenderer({antialias:true,alpha:false,powerPreference:'low-power',failIfMajorPerformanceCaveat:true,preserveDrawingBuffer:false,stencil:false});
   renderer.setPixelRatio(1);renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.05;renderer.shadowMap.enabled=false;
   engine=createVerseGraphics(renderer,scene,camera,message=>{if(!disposed)setGraphicsNotice(message);});
   renderer.domElement.style.cssText='display:block;width:100%;height:100%;touch-action:none;outline:none';renderer.domElement.tabIndex=0;renderer.domElement.setAttribute('aria-label','Troo-Verse city camera view');host.appendChild(renderer.domElement);
  }catch(e){fail(e instanceof Error?'Could not load the city: '+e.message:'Could not load the city safely.',true);return;}
  const dispatchWatchAction=(action:import('./verse-watch-hologram').WatchAction|null)=>{
   if(disposed||!watchActiveRef.current||watchClosing||watchProgress<1||!canUseWatch())return;
     if(action==='summon-imperial')summonImperialFromWatch();
     else if(action==='summon-security')
      securityFromWatch('summon');
     else if(action==='dismiss-security')
      securityFromWatch('dismiss');
     else if(action==='dashboard')openDashboardFromWatch();
     else if(action==='close')retractWatch();
  };
  const canvas=renderer!.domElement;wake.current=()=>{dirty=true;drag=false;pointerId=-1;canvas.focus({preventScroll:true});};
  watchToggle.current=()=>{
   if(chauffeurPending){
    cancelChauffeur('Chauffeur request cancelled.');
   }
   if(watchActiveRef.current){
    retractWatch();
    return;
   }

   if(!canUseWatch())return;

   try{
    if(!hologram){
     hologram=createWatchHologram({host,onAction:dispatchWatchAction});
     scene.add(hologram.root);
    }
   }catch{
    setAvatarNotice('Smartwatch display could not initialize.');
    return;
   }

   closePanels();
   setHudTarget(null);
   keys.clear();
   clearPedestrian();

   watchProgress=0;
   watchClosing=false;
   watchActiveRef.current=true;

   setWatchOpen(true);
   dirty=true;
   canvas.focus({preventScroll:true});
  };

  const resize=()=>{if(disposed||!renderer)return;const w=Math.max(1,host.clientWidth),h=Math.max(1,host.clientHeight),dimensions=graphicsDimensions(w,h,graphicsRef.current.profile);renderer.setSize(dimensions.width,dimensions.height,false);engine?.resize(dimensions.width,dimensions.height);camera.aspect=w/h;camera.fov=w<h?75:64;camera.updateProjectionMatrix();dirty=true;};
  resizeGraphics.current=resize;observer=new ResizeObserver(resize);observer.observe(host);resize();
  const blur=()=>{
   if(chauffeurBusy())cancelChauffeur('Chauffeur request paused safely.');
   closeWatchImmediately();keys.clear();clearPedestrian();dirty=true;drag=false;pointerId=-1;if(autoPlan||autoPreparing)disengage('Autopilot paused when the preview lost focus.');};
  const down=(e:KeyboardEvent)=>{
   if(interiorOpenRef.current){
     keys.clear();
     return;
   }
   if(e.target instanceof HTMLElement&&
      e.target.closest('[data-troo-enterprise-interaction]')){
     keys.clear();
     return;
   }
   const k=e.key.toLowerCase();

   const sceneInput=
    e.target===canvas||
    e.target===document.body||
    e.target===document.documentElement;

   if(watchActiveRef.current){
    if(k==='escape'||(sceneInput&&k==='h'&&!e.repeat)){
     e.preventDefault();
     retractWatch();
    }else if(sceneInput&&k==='enter'&&!e.repeat){
     e.preventDefault();
     openDashboardFromWatch();
    }else if(sceneInput){
     e.preventDefault();
    }

    return;
   }

   if(k==='h'&&sceneInput&&!e.repeat&&
      !e.ctrlKey&&!e.altKey&&!e.metaKey&&canUseWatch()){
    e.preventDefault();
    watchToggle.current();
    return;
   }

   if(e.key==='Escape'){if(navOpenRef.current){closeNavigation();return;}if(autoPlan||autoPreparing){disengage();return;}leaveWorld();return;}if(navOpenRef.current)return;if((k===' '&&!inFlight&&(inVehicle||entering||modeRef.current!=='third'||Boolean(walkingRoof)))||(k==='b'&&!inFlight)||!supportedKeys.has(k)||e.ctrlKey||e.altKey||e.metaKey||(e.target!==canvas&&e.target!==document.body&&e.target!==document.documentElement))return;e.preventDefault();
   if(!e.repeat&&!inVehicle&&!inFlight&&!entering&&modeRef.current!=='orbit'){
    if(k==='r')runRequest.current=true;
    if(k===' ')jumpRequest.current=true;
   }
   if(inVehicle&&['w','a','s','d','arrowup','arrowdown','arrowleft','arrowright'].includes(k)&&(autoPlan||autoPreparing))disengage('Manual takeover · autopilot disengaged.');keys.add(k);};
  const up=(e:KeyboardEvent)=>{keys.delete(e.key.toLowerCase());};
  const pointerDown=(e:PointerEvent)=>{if(interiorOpenRef.current||e.button!==0||drag)return;
   if(inVehicle&&cockpitRef.current&&!passengerOccupied){const screen=fleet?.gpsScreen(),bounds=canvas.getBoundingClientRect();if(screen){const ray=new THREE.Raycaster();ray.setFromCamera(new THREE.Vector2((e.clientX-bounds.left)/bounds.width*2-1,1-(e.clientY-bounds.top)/bounds.height*2),camera);const hit=ray.intersectObject(screen,false)[0];if(hit?.uv){keys.clear();const id=fleet?.gpsHit(hit.uv.x,hit.uv.y);if(id&&!autoPlan&&!autoPreparing)selectDestination(id);dirty=true;openNavigation();return;}}}
   canvas.focus();drag=true;pointerId=e.pointerId;lastX=startX=e.clientX;lastY=startY=e.clientY;canvas.setPointerCapture(e.pointerId);};
  const pointerMove=(e:PointerEvent)=>{if(!drag||e.pointerId!==pointerId||watchActiveRef.current)return;if(inVehicle||inFlight){if(visual.current.freeLook){lookYaw=THREE.MathUtils.clamp(lookYaw-(e.clientX-lastX)*.004,-1.25,1.25);lookPitch=THREE.MathUtils.clamp(lookPitch-(e.clientY-lastY)*.003,-.55,.55);}}else if(modeRef.current==='orbit'){orbit.yaw-=(e.clientX-lastX)*.004;orbit.elevation=THREE.MathUtils.clamp(orbit.elevation+(e.clientY-lastY)*.004,.35,1.48);}
   else if(visual.current.freeLook){yaw-=(e.clientX-lastX)*.004;pitch=THREE.MathUtils.clamp(pitch-(e.clientY-lastY)*.003,-1.05,1.05);}lastX=e.clientX;lastY=e.clientY;dirty=true;};
  const pointerUp=(e:PointerEvent)=>{if(e.pointerId!==pointerId)return;drag=false;pointerId=-1;
   if(e.type!=='pointerup'||inVehicle||inFlight||entering||Math.hypot(e.clientX-startX,e.clientY-startY)>5)return;
   const bounds=canvas.getBoundingClientRect(),ray=new THREE.Raycaster();ray.setFromCamera(new THREE.Vector2((e.clientX-bounds.left)/bounds.width*2-1,1-(e.clientY-bounds.top)/bounds.height*2),camera);
   if(watchActiveRef.current){
    if(!watchClosing&&watchProgress>=1){
     const action=hologram?.hit(ray);

     dispatchWatchAction(action??null);
    }

    return;
   }

   const candidates:THREE.Object3D[]=[];scene.traverse(o=>{if(o.visible&&(o.userData.verseAssetId||o.name==='Airport luxury helicopter'))candidates.push(o);});
   const hit=ray.intersectObjects(candidates,true)[0];let node:THREE.Object3D|undefined=hit?.object;
   while(node&&!node.userData.verseAssetId&&node.name!=='Airport luxury helicopter')node=node.parent??undefined;
   const id=node?.name==='Airport luxury helicopter'?'helicopter':node?.userData.verseAssetId;
   if(typeof id==='string'){setDismissed(null);setHudTarget(id);if(id!=='helicopter')chooseBuilding(id);keys.clear();dirty=true;}
  };
  const wheel=(e:WheelEvent)=>{if(modeRef.current!=='orbit'||inVehicle||inFlight)return;e.preventDefault();orbit.radius=THREE.MathUtils.clamp(orbit.radius+e.deltaY*.12,24,620);dirty=true;};
  const contextLost=(e:Event)=>{e.preventDefault();setQuality(graphicsPreset('mobile'),false);setGraphicsNotice('Mobile profile selected after graphics context loss. Reopen only if this device is safe to use.');fail('Graphics context lost. Use the map instead of reopening 3D on a device that has experienced GPU crashes.',true);};
  const tick=(time:number)=>{if(disposed||entryFailed)return;
   frame=requestAnimationFrame(tick);

   if(interiorOpenRef.current){
     if(chauffeurBusy())cancelChauffeur('Chauffeur request cancelled when entering a building.');
     closeWatchImmediately();
     keys.clear();
     clearPedestrian();
     drag=false;
     pointerId=-1;
     lastRender=time;
     return;
   }

   if(document.hidden){lastRender=time;return;}
   if((inVehicle||inFlight||Boolean(
    chauffeurDispatch&&chauffeurDispatch.lifecycle.phase!=='blocked'
   )||Boolean(
    (securityEscort&&securityActive(securityEscort))||(supportEscort&&securityActive(supportEscort))
   ))&&!checkingAccess&&time-lastAccessCheck>=30000){
    const checkedChauffeur=chauffeurDispatch?.lifecycle.request;
    const checkedSecurity=securityEscort?.requestId;
    const checkedSupport=supportEscort?.requestId;
    checkingAccess=true;lastAccessCheck=time;
    void confirmOperation().then(ok=>{
     if(disposed||ok)return;

     if(securityEscort&&
        securityEscort.requestId===checkedSecurity&&
        securityActive(securityEscort)){
      securityRequest++;
      securityPending=false;
      securityEscort=recallSecurity(securityEscort);

      dirty=true;

      console.warn(
       'TROO Security: membership verification failed. Returning to headquarters.'
      );
     }

     if(supportEscort&&supportEscort.requestId===checkedSupport&&securityActive(supportEscort)){supportEscort=recallSecurity(supportEscort);dirty=true;}
     if(chauffeurDispatch&&
        chauffeurDispatch.lifecycle.request===checkedChauffeur){
      cancelChauffeur('Chauffeur stopped: membership could not be verified.');
     }

     if(inVehicle||inFlight)
      fail('Vehicle membership access expired or could not be verified. Reopen the walking preview.');
    }).finally(()=>{checkingAccess=false;});
   }
   if(time-lastLighting>=10000){lastLighting=time;const now=new Date(),lighting=applyLocalLighting(scene,now);horizon=lighting.horizon;daylight=lighting.day;try{engine?.configure(graphicsRef.current,daylight);}catch{fail('Graphics settings could not initialize. Switch to Mobile before reopening.',true);return;}setTimeLabel(lighting.phase+' · '+now.toLocaleTimeString([], {hour:'numeric',minute:'2-digit'}));dirty=true;}
   if(time-lastRender<1000/GRAPHICS_BUDGETS[graphicsRef.current.profile].fps-1)return;const dt=Math.min(.06,(time-lastRender)/1000);lastRender=time;
   if(patrol&&patrolScene&&dt>0){
    try{
     const previous=patrol.walking.position;

     patrol=stepPatrolController(
      patrol,layout,dt,patrolObstacles()
     );

     const person=patrol.walking.position;

     const walking=Math.hypot(
      person.x-previous.x,
      person.z-previous.z
     )>.0001;

     patrolScene.pose({
      car:patrol.driving.car,
      officer:{
       x:person.x,
       y:verseWalkingHeight(person,layout),
       z:person.z,
       yaw:patrol.walking.yaw,
       visible:!patrol.lifecycle.occupied,
       walking
      }
     },dt);

     dirty=true;
    }catch(error){
     console.warn('TROO PD patrol stopped safely:',error);
     patrolScene.dispose();
     patrolScene=undefined;
     patrol=null;
    }
   }
   if(chauffeurStopRequested&&dt>0&&
      chauffeurDispatch?.lifecycle.phase==='driving-destination'&&
      time-lastStopProbe>=250){

    lastStopProbe=time;

    prepareChauffeurRequestedExit();
   }

   if(chauffeurDispatch&&dt>0&&(
    chauffeurDispatch.lifecycle.phase==='driving-pickup'||
    chauffeurDispatch.lifecycle.phase==='driving-destination'
   )){
    const passengerJourney=
     chauffeurDispatch.lifecycle.phase==='driving-destination';

    chauffeurDispatch=stepChauffeurDispatch(
     chauffeurDispatch,dt,[
      ...chauffeurObstacles(),
      ...(passengerJourney?[]:[actorRect(position)])
     ]
    );

    applyChauffeurVehicle(chauffeurDispatch,dt);

    if(passengerJourney&&time-lastGPS>1000){
     lastGPS=time;

     const leg=chauffeurDispatch.legs[
      chauffeurDispatch.index
     ];

     if(leg){
      currentRoute={
       ...leg.plan.route,
       points:[
        {x:vehicle.x,z:vehicle.z},
        ...leg.plan.segments.slice(
         chauffeurDispatch.progress.index
        ).map(segment=>segment.end)
       ],
       distance:chauffeurDispatch.progress.remaining,
       instruction:'Camille is following your route'
      };

      setGps(currentRoute);
      fleet?.navigation(currentRoute);
     }
    }

    if(chauffeurDispatch.lifecycle.phase==='parked-pickup'||
       chauffeurDispatch.lifecycle.phase==='parked-destination'){

     const dropoff=
      chauffeurDispatch.lifecycle.phase==='parked-destination';

     if(dropoff){
      chauffeurStopRequested=false;
      setChauffeurStopPending(false);
     }

     const actor=imperialFleet?.chauffeur;
     const doors=imperialFleet?.imperialDoors;

     const plan=planChauffeurWalking(
      chauffeurDispatch.car,
      chauffeurDispatch.boarding,
      chauffeurStaticClear
     );

     chauffeurService=actor&&doors&&plan?
      createChauffeurDoorService(
       chauffeurDispatch.lifecycle,plan,actor,doors
      ):null;

     if(!chauffeurService){
      cancelChauffeur(dropoff
       ?'Arrival reached, but door clearance is obstructed.'
       :'Pickup surroundings are obstructed.'
      );
     }else{
      if(dropoff&&currentRoute){
       currentRoute={
        ...currentRoute,
        points:[{x:vehicle.x,z:vehicle.z}],
        distance:0,
        instruction:'Destination reached'
       };

       setGps(currentRoute);
       fleet?.navigation(currentRoute);
      }

      setChauffeurNotice(dropoff
       ?'We have arrived. Camille is preparing your door.'
       :'Camille has arrived. Preparing your door.'
      );
     }
    }else if(chauffeurDispatch.lifecycle.phase==='blocked'){
     cancelChauffeur(passengerJourney
      ?'Camille has stopped safely because the route is obstructed.'
      :'Chauffeur stopped safely. Summon again when clear.'
     );
    }
   }

   if(chauffeurService&&chauffeurDispatch&&dt>0){
    const before=chauffeurService.phase();

    const lifecycle=chauffeurService.tick(
     chauffeurDispatch.car,dt,
     chauffeurDynamicClear,
     p=>verseWalkingHeight(p,layout)
    );

    chauffeurDispatch={...chauffeurDispatch,lifecycle};

    const after=chauffeurService.phase();

    if(after!==before){
     if(after==='awaiting-passenger'){
      setChauffeurNotice(
       lifecycle.phase==='awaiting-exit'
        ?'Camille is holding your door. You may exit.'
        :'Camille is holding your rear passenger door.'
      );
     }else if(after==='blocked'){
      setChauffeurNotice(
       'Chauffeur service paused: path obstructed.'
      );
     }else if(after==='done'){
      if(lifecycle.phase==='complete'){
       chauffeurService=null;
       chauffeurDispatch=null;

       setChauffeurNotice(
        'You have arrived. Camille is available from your watch.'
       );
      }else{
       setChauffeurNotice(
        'Camille: Where are we going?'
       );
      }
     }
    }

    if(after!==before||(after!=='blocked'&&after!=='done'))dirty=true;
   }

   const avatarBefore={...position};
   const forwardKey=keys.has('w')||keys.has('arrowup'),reverseKey=keys.has('s')||keys.has('arrowdown');
   let f=Number(forwardKey)-Number(reverseKey);const s=Number(keys.has('d'))-Number(keys.has('a'));
   if(!inVehicle&&!inFlight&&!entering&&!watchActiveRef.current&&!pedestrianAirborne&&modeRef.current==='third'){
    const result=stepReverseView(reverseView,yaw,reverseKey,Boolean(forwardKey||s||keys.has('q')||keys.has('e')||keys.has('arrowleft')||keys.has('arrowright')),dt);
    if(result.yaw!==yaw||result.state.cameraYaw!==reverseView.cameraYaw)dirty=true;
    yaw=result.yaw;reverseView=result.state;reverseFaceOnly=result.faceOnly;
    if(reverseKey)f=result.forward;
   }else{reverseView=freshReverseView();reverseFaceOnly=false;}
   for(const key of touchMovement.current){
    if(!keys.has(key))touchMovement.current.delete(key);
   }
   if(watchActiveRef.current&&!canUseWatch()){
    closeWatchImmediately();
   }

   const pedestrianEnabled=
    !watchActiveRef.current&&!inVehicle&&!inFlight&&!entering&&
    modeRef.current!=='orbit'&&!firstFrame;
   const wasAirborne=pedestrianAirborne;
   const step=stepPedestrianMotion(pedestrian,{
    enabled:pedestrianEnabled,
    canJump:pedestrianEnabled&&
     modeRef.current==='third'&&!walkingRoof&&
     Boolean(avatar&&avatarChoiceRef.current===requestedAvatar),
    moving:Boolean(f||s),
    runHeld:keys.has('r')||runRequest.current,
    shiftHeld:keys.has('shift'),
    jumpHeld:keys.has(' ')||jumpRequest.current,
    touchMoving:
     (f>0&&touchMovement.current.has('arrowup'))||
     (f!==0&&touchMovement.current.has('arrowdown'))
   },dt);
   jumpRequest.current=false;
   runRequest.current=false;
   if(pedestrian.height!==step.state.height)dirty=true;
   pedestrian=step.state;
   pedestrianRunning=step.running;
   pedestrianAirborne=step.airborne;
   pedestrianAirborneRef.current=step.airborne;
   if(step.airborne&&!wasAirborne){
    const forward=f||s?f:1;
    const sideways=s;
    const length=Math.hypot(forward,sideways);
    const speed=WALK_SPEED*step.speedMultiplier;
    const vx=(-Math.sin(yaw)*forward+Math.cos(yaw)*sideways)/length*speed;
    const vz=(-Math.cos(yaw)*forward-Math.sin(yaw)*sideways)/length*speed;
    jumpMomentum={x:vx,z:vz,heading:Math.atan2(-vx,-vz)};
   }
   if(!step.airborne)jumpMomentum=null;
   if(inFlight){
    if(flightDoorUntil&&time>=flightDoorUntil){flightDoorUntil=0;heli?.door(false);}
    if(!flightDoorUntil){
     helicopter=stepHelicopter(helicopter,helicopterInput(keys),dt,terrain);
    }
    heli?.pose(helicopter,dt,true);dirty=true;
   }else if(inVehicle&&passengerOccupied){
    // Chauffeur dispatch exclusively controls vehicle movement.
    keys.clear();
    touchMovement.current.clear();
   }else if(inVehicle){
    if(doorUntil&&time>=doorUntil){doorUntil=0;fleet?.door(false);dirty=true;}
    if(!doorUntil){
     const boost=(keys.has('s')||keys.has('boost'))&&!keys.has('arrowdown'),forward=keys.has('w')||keys.has('arrowup')||boost;const throttle=Number(forward&&!keys.has('arrowdown'))-Number(keys.has('arrowdown')),turn=Number(keys.has('a')||keys.has('arrowleft'))-Number(keys.has('d')||keys.has('arrowright'));
     if((throttle||turn)&&(autoPlan||autoPreparing))disengage('Manual takeover · autopilot disengaged.');
     let next:VehicleState;
     if(autoPlan&&autoProgress){
      const result=stepAutoDrive(vehicle,autoPlan,autoProgress,dt,memberRoadObstacles());next=result.car;autoProgress=result.state;
      if(result.state.status!=='driving'){const arrived=result.state.status==='arrived';vehicle=next;fleet?.pose(vehicle,dt);autoPlan=null;autoProgress=null;setAutoActive(false);setAutoNotice(arrived?'Destination reached · vehicle stopped.':'Autopilot stopped · route obstructed. Take over manually.');if(arrived&&currentRoute){currentRoute={...currentRoute,points:[{x:vehicle.x,z:vehicle.z}],distance:0,instruction:'Arrived · vehicle stopped'};fleet?.navigation(currentRoute);setGps(currentRoute);}else recalc();dirty=true;}
     }else next=stepVehicle(vehicle,throttle,turn,dt,[],memberRoadObstacles(),boost,garageScene?GARAGE_ROADS:[],memberCarId);
     const stopped=Boolean(throttle)&&next.x===vehicle.x&&next.z===vehicle.z&&next.speed===0;if(stopped!==lastBlocked){lastBlocked=stopped;setBlocked(stopped);}
     if(next.x!==vehicle.x||next.z!==vehicle.z||next.yaw!==vehicle.yaw||next.speed!==vehicle.speed||next.steer!==vehicle.steer){vehicle=next;fleet?.pose(vehicle,dt);dirty=true;}
     if(gpsRef.current&&time-lastGPS>1000){lastGPS=time;recalc();}
    }
   }else if(!entering&&modeRef.current==='orbit'){const zoom=Number(keys.has('f'))-Number(keys.has('r'));if(zoom){orbit.radius=THREE.MathUtils.clamp(orbit.radius+zoom*dt*100,24,620);dirty=true;}const turn=Number(keys.has('arrowleft'))-Number(keys.has('arrowright'));if(turn){orbit.yaw+=turn*dt*1.25;dirty=true;}}else if(!entering&&!watchActiveRef.current&&modeRef.current!=='orbit'){const left=Number(keys.has('q')||keys.has('arrowleft')),right=Number(keys.has('e')||keys.has('arrowright'));if(left!==right){yaw+=(left-right)*dt*1.55;dirty=true;}

   if(f||s||jumpMomentum){
    const length=Math.hypot(f,s)||1;
    const speed=WALK_SPEED*step.speedMultiplier*dt;
    const dx=jumpMomentum?jumpMomentum.x*dt:
     (-Math.sin(yaw)*f+Math.cos(yaw)*s)/length*speed;
    const dz=jumpMomentum?jumpMomentum.z*dt:
     (-Math.cos(yaw)*f-Math.sin(yaw)*s)/length*speed;const next=walkingRoof?(canWalk({x:position.x+dx,z:position.z+dz})?{x:position.x+dx,z:position.z+dz}:position):moveVerseWalker(position,dx,dz,walkSolids());if(next.x!==position.x||next.z!==position.z){
     const crossedEntrance=
       !walkingRoof&&!pedestrianAirborne&&
       !firstFrame&&
       !interiorOpenRef.current&&
       crossesTrooIdEntrance(position,next,layout);

     const crossedSmartTrust=
       !walkingRoof&&!pedestrianAirborne&&
       !firstFrame&&
       !interiorOpenRef.current&&
       crossesSmartTrustEntrance(position,next,layout);

     const crossedNft=
       !walkingRoof&&!pedestrianAirborne&&
       !firstFrame&&
       !interiorOpenRef.current&&
       crossesNftEntrance(position,next,layout);

     const crossedRecording=
       !walkingRoof&&!pedestrianAirborne&&
       !firstFrame&&!interiorOpenRef.current&&
       !watchActiveRef.current&&
       crossesRecordingEntrance(position,next,layout);

     const crossedStadium=
       !walkingRoof&&!pedestrianAirborne&&!firstFrame&&
       !interiorOpenRef.current&&
       crossesVerseStadiumEntrance(
         position,next,layout
       );

     const crossedAirport=
       !walkingRoof&&!pedestrianAirborne&&!firstFrame&&
       !interiorOpenRef.current&&
       crossesAirportTerminalEntrance(
         position,next,layout
       );

     position=next;
     dirty=true;

     if(crossedEntrance){
       keys.clear();
       openTrooIdInterior();
       return;
     }

     if(crossedSmartTrust){
       keys.clear();
       openBuildingInterior('smart-trust');
       return;
     }

     if(crossedNft){
       keys.clear();
       openBuildingInterior('nft');
       return;
     }

     if(crossedRecording){
       keys.clear();
       openBuildingInterior('recording');
       return;
     }

     if(crossedStadium){
       keys.clear();
       openBuildingInterior('stadium');
       return;
     }

     if(crossedAirport){
       keys.clear();
       openBuildingInterior('airport');
       return;
     }
    }}}
   updateSecurityEscort(dt);
   updateSupportEscort(dt);
   convoyDt=dt;
   if(inVehicle&&passengerOccupied&&convoyViewRef.current)dirty=true;
   if(!passengerOccupied&&convoyViewRef.current){convoyViewRef.current=false;setConvoyView(false);convoyCamera=null;}
   syncAvatar(!inFlight&&!inVehicle&&!entering&&modeRef.current==='third',dt,avatarBefore);

   if(watchActiveRef.current&&avatar){
    watchProgress=THREE.MathUtils.clamp(
     watchProgress+(watchClosing?-1.8:1.0)*dt,0,1
    );

    if(watchClosing&&watchProgress===0){
     closeWatchImmediately();
    }else{
     avatar.watchGesture(
      Math.min(1,watchProgress/.65)
     );
     dirty=true;
    }
   }
   const stadium=findPlacement(layout,'stadium');if(stadium?.enabled&&!inFlight&&!inVehicle&&modeRef.current!=='orbit'&&Math.hypot(position.x-stadium.x,position.z-stadium.z)<75)dirty=true;
   if(dirty){try{render();if(renderer?.getContext().isContextLost()){fail('Graphics context lost. Use the city map or retry in Mobile mode.',true);return;}if(firstFrame&&!entryFailed){firstFrame=false;if(autoEnter)finishVerseEntry(entryStorage());setLoading(false);}}catch{fail('3D rendering stopped. Use the city map or retry in Mobile mode.',true);return;}if(time-lastUI>100){updateUI();lastUI=time;}}
  };
  goGarage.current=()=>{if(chauffeurBusy())return false;if(inVehicle||inFlight||entering||pedestrianAirborneRef.current||!garageScene)return false;const spot=garageVisitPoint(p=>canWalkVerse(p,walkSolids()));if(!spot){setVehicleNotice('Garage entrance obstructed. Try again when clear.');return false;}clearPedestrian();walkingRoof=undefined;position=spot;yaw=TROO_GARAGE_SITE.yaw;pitch=0;setHudTarget(null);setDismissed(null);chooseMode(modeRef.current==='third'?'third':'first');dirty=true;updateUI();canvas.focus();host.scrollIntoView({block:'center',behavior:'smooth'});return true;};
  goCar.current=(id=memberCarId)=>{if(chauffeurBusy())return;if(inVehicle||inFlight||entering||!chooseMemberCar(id))return;const spot=vehicleBoardingPoint(vehicle,layout,memberRoadObstacles());if(!spot)return;walkingRoof=undefined;position=spot;yaw=Math.atan2(spot.x-vehicle.x,spot.z-vehicle.z);pitch=0;chooseMode(modeRef.current==='third'?'third':'first');dirty=true;updateUI();host.scrollIntoView({block:'center',behavior:'smooth'});};
  chooseChauffeurDestination.current=(id:string)=>{
   if(!canChooseChauffeurDestination()||!id)return;

   const destination=gpsDestinations(
    layout,namesRef.current
   ).find(item=>item.id===id);

   if(!destination||!chauffeurDispatch)return;

   const serviceRequest=chauffeurDispatch.lifecycle.request;
   const token=++chauffeurRequest;

   chauffeurPending=true;
   setChauffeurDestinationBusy(true);
   keys.clear();

   setChauffeurNotice(
    'Camille is checking your destination route…'
   );

   void (async()=>{
    const approved=await confirmOperation();

    if(disposed||token!==chauffeurRequest)return;

    if(!approved){
     setChauffeurNotice(
      'Approved membership could not be verified.'
     );
     return;
    }

    if(!canChooseChauffeurDestination(true)||
       !chauffeurDispatch||
       chauffeurDispatch.lifecycle.request!==serviceRequest)
     return;

    const planned=beginChauffeurDestination(
     chauffeurDispatch,
     id,
     layout,
     chauffeurObstacles(),
     destination.name
    );

    if(!planned){
     setChauffeurNotice(
      'No clear passenger drop-off is available there. Please choose another destination.'
     );
     return;
    }

    // Retire completed pickup controller before departure.
    chauffeurService=null;
    chauffeurDispatch=planned;

    const route=planned.legs[0].plan.route;

    gpsRef.current=id;
    pinRef.current=undefined;
    setPin(undefined);
    setGpsId(id);

    currentRoute=route;
    setGps(route);
    fleet?.navigation(route);

    lastGPS=performance.now();
    lastAccessCheck=performance.now();

    setChauffeurNotice(
     'Camille is taking you to '+destination.name+'.'
    );

    closeNavigation();
    keys.clear();
    dirty=true;
    canvas.focus();

   })().catch(()=>{
    if(!disposed&&token===chauffeurRequest)
     setChauffeurNotice(
      'Camille could not prepare that route.'
     );
   }).finally(()=>{
    if(!disposed&&token===chauffeurRequest){
     chauffeurPending=false;
     setChauffeurDestinationBusy(false);
     dirty=true;
     updateUI();
    }
   });
  };

  resumeChauffeurDoorService.current=()=>{
   if(!canResumeChauffeurService())return;

   const service=chauffeurService;
   const dispatch=chauffeurDispatch;
   const car=imperialPose();

   if(!service||!dispatch||!car)return;

   if(!service.resume(
    car,chauffeurDynamicClear
   )){
    setChauffeurNotice(
     'Camille is waiting for the obstruction to clear.'
    );

    dirty=true;
    return;
   }

   chauffeurDispatch={
    ...dispatch,
    car:{...car},
    lifecycle:service.lifecycle()
   };

   setChauffeurServicePaused(false);

   setChauffeurNotice(
    'Camille is continuing your door service.'
   );

   dirty=true;
   updateUI();
  };

  requestChauffeurSafeExit.current=()=>{
   if(!canRequestChauffeurExit()||!chauffeurDispatch||
      chauffeurStopRequested)
    return;

   if(prepareChauffeurRequestedExit()){
    updateUI();
    return;
   }

   if(chauffeurDispatch.lifecycle.phase==='driving-destination'){
    chauffeurStopRequested=true;
    lastStopProbe=-Infinity;

    setChauffeurStopPending(true);
    setChauffeurNotice(
     'Camille is looking for a safe place to stop.'
    );

    dirty=true;
    updateUI();
    return;
   }

   setChauffeurNotice(
    'There is not enough clearance to exit here. Choose another destination or retry when clear.'
   );

   dirty=true;
   updateUI();
  };

  exitChauffeur.current=()=>{
   if(!canExitChauffeur())return;

   const service=chauffeurService;
   const dispatch=chauffeurDispatch;

   if(!service||!dispatch)return;

   const spot={...service.plan.passengerBoarding};

   if(!canWalkVerse(spot,walkSolids()))return;

   if(!service.confirmPassenger(
    dispatch.lifecycle.request,
    vehicle,false,true
   ))return;

   chauffeurDispatch={
    ...dispatch,lifecycle:service.lifecycle()
   };

   passengerOccupied=false;
   inVehicle=false;

   setChauffeuredPassenger(false);
   setChauffeurExitReady(false);
   setChauffeurDestinationReady(false);
   setDriving(false);

   cockpitRef.current=false;
   setCockpit(false);
   fleet?.cockpit?.(false);

   // Exit at the actual verified rear door.
   position=spot;
   walkingRoof=undefined;
   yaw=Math.atan2(
    vehicle.x-spot.x,vehicle.z-spot.z
   );
   pitch=0;
   lookYaw=lookPitch=0;

   clearPedestrian();
   keys.clear();

   gpsRef.current='';
   pinRef.current=undefined;
   currentRoute=null;
   setGpsId('');
   setPin(undefined);
   setGps(null);
   fleet?.navigation(null);

   chooseMode(
    modeRef.current==='third'?'third':'first'
   );

   setChauffeurNotice(
    'Camille is closing your passenger door.'
   );

   dirty=true;
   updateUI();
   canvas.focus();
  };

  boardChauffeur.current=()=>{
   if(!canBoardChauffeur())return;

   const service=chauffeurService;
   const dispatch=chauffeurDispatch;
   const rig=imperialFleet;

   if(!service||!dispatch||!rig)return;

   const request=dispatch.lifecycle.request;

   entering=true;
   setVehicleBusy(true);
   keys.clear();

   void (async()=>{
    if(!await confirmOperation()){
     if(!disposed)
      setChauffeurNotice('Approved membership required.');
     return;
    }

    if(disposed||
       chauffeurService!==service||
       chauffeurDispatch?.lifecycle.request!==request||
       !canBoardChauffeur(true))
     return;

    await rig.enter();

    if(disposed||
       chauffeurService!==service||
       chauffeurDispatch?.lifecycle.request!==request||
       !canBoardChauffeur(true))
     return;

    const actualCar=imperialPose();
    if(!actualCar)return;

    const selected=memberCarId==='imperial'
     ?{
       id:memberCarId,
       car:vehicle,
       parked:parkedMemberCars
      }
     :selectMemberCar(
       memberCarId,vehicle,parkedMemberCars,
       'imperial',false
      );

    if(!selected)return;

    if(!service.confirmPassenger(
      request,actualCar,true,true
    ))return;

    // Commit verified rear-seat occupancy without opening
    // the ordinary manual-driving entry path.
    memberCarId=selected.id;
    vehicle=selected.car;
    parkedMemberCars=selected.parked;
    fleet=rig;

    if(chauffeurDispatch){
     chauffeurDispatch={
      ...chauffeurDispatch,
      lifecycle:service.lifecycle()
     };
    }

    passengerOccupied=true;
    inVehicle=true;

    setActiveCarId('imperial');
    setCar({...vehicle});
    setDriving(true);
    setChauffeuredPassenger(true);
    setChauffeurBoardable(false);

    clearPedestrian();
    keys.clear();
    setBlocked(false);
    lastBlocked=false;
    lookYaw=lookPitch=0;

    cockpitRef.current=true;
    setCockpit(true);
    rig.cockpit?.(true);

    rig.destinations(
     gpsDestinations(layout,namesRef.current)
    );

    lastAccessCheck=performance.now();
    lastLighting=-Infinity;
    setVehicleNotice('');
    setHudTarget(null);
    setDismissed(null);

    setChauffeurNotice(
     'Camille is returning to the driver seat.'
    );

    dirty=true;
    canvas.focus();
   })().catch(()=>{
    if(!disposed)
     setChauffeurNotice(
      'Passenger boarding could not be completed.'
     );
   }).finally(()=>{
    entering=false;

    if(!disposed){
     setVehicleBusy(false);
     dirty=true;
     updateUI();
    }
   });
  };

  enterCar.current=()=>{if(pedestrianAirborne||watchActiveRef.current||inVehicle||inFlight||entering||!fleet||walkingRoof||modeRef.current==='orbit'||!reachableMemberCar(memberCarId,vehicle)||!canEnterVehicle(position,vehicle,canDrive)||chauffeurBusy())return;entering=true;setVehicleBusy(true);keys.clear();setVehicleNotice(memberCarId==='suv'?'Preparing detailed cockpit…':'Preparing TROO Imperial…');
   void (async()=>{
     if(!await confirmOperation()){if(!disposed)setVehicleNotice('Driving requires a current, active and approved member account.');return;}
     if(disposed||!fleet)return;
     await fleet.enter();lastLighting=-Infinity;
     if(!disposed)fleet?.chauffeur?.hide();
     if(disposed)return;lastAccessCheck=performance.now();inVehicle=true;lookYaw=lookPitch=0;setDriving(true);fleet?.destinations(gpsDestinations(layout,namesRef.current));setVehicleNotice(garageScene?'Drive connected streets and TROO Garage near TROO ID. Park within a marked bay to exit.':'Drive all connected streets. Steering automatically slows the SUV for tight turns. Sidewalks and building lots remain off limits.');cockpitRef.current=false;setCockpit(false);fleet?.pose(vehicle,0);fleet?.door(true);doorUntil=performance.now()+500;dirty=true;canvas.focus();})().catch(()=>{if(!disposed)setVehicleNotice('Vehicle could not load; walking remains available.');}).finally(()=>{entering=false;if(!disposed)setVehicleBusy(false);});
  };
  leaveCar.current=()=>{if(!inVehicle||entering)return;
   if(sentinelRiding){sentinelExit.current();return;}
   if(passengerOccupied){
    if(canExitChauffeur())
     exitChauffeur.current();
    else
     requestChauffeurSafeExit.current();
    return;
   }if(autoPlan||autoPreparing){disengage();return;}const spot=garageScene&&garageContains(vehicle)?garageExitPoint(vehicle,p=>canWalkVerse(p,walkSolids())):vehicleExit(vehicle,layout,memberRoadObstacles());if(!spot){setVehicleNotice(garageScene&&garageContains(vehicle)?'Stop fully within a marked garage parking bay before exiting.':'Stop the vehicle before exiting to a clear sidewalk.');return;}fleet?.door(false);fleet?.exit();
   cockpitRef.current=false;setCockpit(false);
   inVehicle=false;setDriving(false);gpsRef.current='';pinRef.current=undefined;setPin(undefined);setGpsId('');setGps(null);setAutoNotice('');fleet?.navigation(null);setVehicleNotice('Vehicle parked.');setBlocked(false);position=spot;chooseMode(modeRef.current==='third'?'third':'first');dirty=true;updateUI();};
  goHeli.current=()=>{if(chauffeurBusy())return;if(inVehicle||inFlight||entering)return;refreshTerrain();const spot=helicopterExit(helicopter,terrain.solids,terrain);if(!spot){setFlightNotice('Helicopter is not accessible.');return;}walkingRoof=roofAt(helicopter,terrain);position=spot;setHudTarget('helicopter');setDismissed(null);setFlightNotice(helicopterBoardingMessage(spot,helicopter,canDrive,terrain,walkingRoof?.height??0));yaw=Math.atan2(spot.x-helicopter.x,spot.z-helicopter.z);pitch=0;chooseMode('first');dirty=true;updateUI();host.scrollIntoView({block:'center',behavior:'smooth'});};
  goAircraft.current=()=>{if(chauffeurBusy())return;if(inVehicle||inFlight||entering)return;const spot=aircraftViewingPoint(layout,walkSolids());if(!spot){setFlightNotice('No clear path to the airliner viewing apron.');return;}walkingRoof=undefined;position=spot;yaw=spot.yaw;pitch=-.03;chooseMode('first');dirty=true;updateUI();host.scrollIntoView({block:'center',behavior:'smooth'});};
  enterHeli.current=()=>{if(pedestrianAirborne||watchActiveRef.current||inVehicle||inFlight||entering||!heli||chauffeurBusy())return;if(modeRef.current==='orbit'||!canEnterHelicopter(position,helicopter,canDrive,terrain,walkingRoof?.height??0)){setFlightNotice(helicopterBoardingMessage(position,helicopter,canDrive,terrain,walkingRoof?.height??0));return;}
   entering=true;setVehicleBusy(true);keys.clear();
   void confirmOperation().then(ok=>{if(disposed)return;if(!ok||!heli){setFlightNotice('Flying requires a current, active and approved member account.');return;}
    lastAccessCheck=performance.now();refreshTerrain();walkingRoof=undefined;inFlight=true;lookYaw=lookPitch=0;flightCockpitRef.current=true;setFlightCockpit(true);setFlying(true);heli.door(true);flightDoorUntil=performance.now()+500;setFlightNotice('↑ ascend · ↓ land · ←/→ turn · F forward · B reverse. Lift off 2 m before moving.');setHudTarget(null);dirty=true;canvas.focus();
   }).finally(()=>{entering=false;if(!disposed)setVehicleBusy(false);});
  };
  leaveHeli.current=()=>{if(!inFlight||flightDoorUntil)return;refreshTerrain();const spot=helicopterExit(helicopter,terrain.solids,terrain);if(!spot){setFlightNotice('Land on clear ground or a supported rooftop, with room to exit.');return;}inFlight=false;keys.clear();setFlying(false);heli?.door(false);walkingRoof=roofAt(helicopter,terrain);position=spot;yaw=Math.atan2(helicopter.x-spot.x,helicopter.z-spot.z);pitch=-.12;chooseMode(modeRef.current==='third'?'third':'first');setFlightNotice(walkingRoof?'Rooftop landing · enjoy the view.':'Helicopter parked on clear ground.');dirty=true;updateUI();};
  returnTrooIdRef.current=()=>{
   if(disposed||inVehicle||inFlight||entering||
      !interiorOpenRef.current)return false;

   const solids=walkSolids();
   const building=interiorBuildingRef.current;

   if(!building)return false;

   const resolveReturn=building==='smart-trust'
     ?resolveSmartTrustReturn
     :building==='nft'
       ?resolveNftReturn
       :building==='recording'
         ?resolveRecordingReturn
         :building==='stadium'
         ?resolveVerseStadiumReturn
         :building==='airport'
           ?resolveAirportTerminalReturn
           :resolveTrooIdReturn;

   const spot=resolveReturn(
     layout,p=>canWalkVerse(p,solids)
   );

   if(!spot)return false;

   walkingRoof=undefined;
   position={x:spot.x,z:spot.z};
   yaw=spot.yaw;
   pitch=0;
   keys.clear();
   drag=false;
   pointerId=-1;
   dirty=true;
   updateUI();

   return true;
  };
  reset.current=()=>{if(chauffeurBusy())return;if(inVehicle||inFlight||entering)return;walkingRoof=undefined;position={x:SPAWN.x,z:SPAWN.z};yaw=SPAWN.yaw;pitch=-.012;orbit={...ORBIT_START};keys.clear();dirty=true;updateUI();canvas.focus();};
  focus.current=(id:string)=>{if(chauffeurBusy())return;if(inVehicle||inFlight||entering)return;const p=findPlacement(layout,id);if(!p?.enabled)return;const r=placementRect(p);orbit={yaw:.45,elevation:.72,radius:Math.min(480,Math.max(45,Math.max(r.maxX-r.minX,r.maxZ-r.minZ)*1.6)),x:p.x,z:p.z};chooseMode('orbit');dirty=true;host.scrollIntoView({block:'center',behavior:'smooth'});};
  arrive.current=(id:string)=>{if(chauffeurBusy())return;if(inVehicle||inFlight||entering)return;const spot=id==='nft'
    ?nftArrival(layout,p=>canWalkVerse(p,walkSolids()))
    :id==='recording'
      ?recordingArrival(layout,p=>canWalkVerse(p,walkSolids()))
      :id==='stadium'
      ?verseStadiumArrival(
        layout,p=>canWalkVerse(p,walkSolids())
      )
      :id==='airport'
        ?airportTerminalArrival(
          layout,p=>canWalkVerse(p,walkSolids())
        )
        :assetArrival(id,layout,walkSolids());if(!spot){setVehicleNotice('No clear pedestrian arrival at this building.');return;}walkingRoof=undefined;position={x:spot.x,z:spot.z};setHudTarget(id);setDismissed(null);yaw=spot.yaw;pitch=-.012;chooseMode((id==='nft'||id==='recording'||id==='stadium'||id==='airport')&&modeRef.current==='third'?'third':'first');dirty=true;updateUI();canvas.focus();host.scrollIntoView({block:'center',behavior:'smooth'});};
  window.addEventListener('keydown',down);window.addEventListener('keyup',up);window.addEventListener('blur',blur);document.addEventListener('visibilitychange',blur);canvas.addEventListener('pointerdown',pointerDown);canvas.addEventListener('pointermove',pointerMove);canvas.addEventListener('pointerup',pointerUp);canvas.addEventListener('pointercancel',pointerUp);canvas.addEventListener('lostpointercapture',pointerUp);canvas.addEventListener('webglcontextlost',contextLost);canvas.addEventListener('wheel',wheel,{passive:false});frame=requestAnimationFrame(tick);canvas.focus();updateUI();
  cleanupInput=()=>{window.removeEventListener('keydown',down);window.removeEventListener('keyup',up);window.removeEventListener('blur',blur);document.removeEventListener('visibilitychange',blur);canvas.removeEventListener('pointerdown',pointerDown);canvas.removeEventListener('pointermove',pointerMove);canvas.removeEventListener('pointerup',pointerUp);canvas.removeEventListener('pointercancel',pointerUp);canvas.removeEventListener('lostpointercapture',pointerUp);canvas.removeEventListener('webglcontextlost',contextLost);canvas.removeEventListener('wheel',wheel);};
  }
  void start().catch(()=>fail('Could not initialize the city graphics. Use the city map or try Mobile mode.',true));
  return()=>{closeWatchImmediately();hologram?.dispose();watchToggle.current=()=>{};watchReset.current=()=>{};disposed=true;abort.abort();
   securityScene?.dispose();
   supportScene?.dispose();supportScene=undefined;supportEscort=null;
   securityScene=undefined;
   securityEscort=null;
   convoyViewRef.current=false;setConvoyView(false);
   avatarAbort?.abort();avatar?.dispose();keys.clear();
   interiorOpenRef.current=false;
   interiorBuildingRef.current=null;
   setInteriorBuilding(null);
   returnTrooIdRef.current=()=>false;
   setInteriorOpen(false);autoRequest++;autoStart.current=()=>{};autoStop.current=()=>{};autoPlan=null;autoProgress=null;navOpenRef.current=false;setNavOpen(false);setSettingsOpen(false);setTravelOpen(false);setExpanded(false);setAutoActive(false);setAutoPending(false);
   cockpitRef.current=false;setCockpit(false);
   boardChauffeur.current=()=>{};
   chooseChauffeurDestination.current=()=>{};
   exitChauffeur.current=()=>{};
   requestChauffeurSafeExit.current=()=>{};
   resumeChauffeurDoorService.current=()=>{};

   chauffeurStopRequested=false;
   setChauffeurStopPending(false);
   setChauffeurStopAvailable(false);
   setChauffeurPickupGuide(null);

   setChauffeurServicePaused(false);
   setChauffeurRecoveryReady(false);
   setChauffeurDestinationReady(false);
   setChauffeurDestinationBusy(false);
   setChauffeurExitReady(false);

   passengerOccupied=false;
   sentinelRiding=false;sentinelBoarding=false;setSentinelRidingUI(false);setSentinelReadyUI(false);setSentinelNear(false);setSentinelBoardingUI(false);
   enterSentinel.current=()=>{};sentinelDestination.current=()=>{};sentinelExit.current=()=>{};cancelSentinelBoard.current=()=>{};
   setChauffeuredPassenger(false);
   setChauffeurBoardable(false);
   setDriving(false);setFlying(false);gpsRef.current='';pinRef.current=undefined;setGpsId('');setGps(null);setPin(undefined);enterCar.current=()=>{};leaveCar.current=()=>{};goCar.current=()=>{};goGarage.current=()=>false;goHeli.current=()=>{};goAircraft.current=()=>{};enterHeli.current=()=>{};leaveHeli.current=()=>{};refreshGPS.current=()=>{};focus.current=()=>{};reset.current=()=>{};wake.current=()=>{};invalidate.current=()=>{};centerLook.current=()=>{};arrive.current=()=>{};cancelAnimationFrame(frame);observer?.disconnect();cleanupInput();resizeGraphics.current=()=>{};engine?.dispose();patrolScene?.dispose();garageScene?.dispose();heli?.dispose();suvFleet?.dispose();imperialFleet?.dispose();expansion?.dispose();world?.dispose();if(maps){Object.values(maps).forEach(t=>t.dispose());maps=undefined;}renderer?.dispose();renderer?.domElement.remove();};
 },[running,canDrive,layout]);
 const activeHud=hudTarget;
 const hudVisible=running&&!interiorOpen&&!loading&&!driving&&!flying&&activeHud!==null&&dismissed!==activeHud;
 const nearSUV=memberCarNear&&running&&!loading&&!driving&&!flying&&mode!=='orbit'&&!view.interior?.startsWith('Rooftop')&&canEnterVehicle(view,car,true);
 const nearAircraft=running&&!loading&&!driving&&!flying&&mode!=='orbit'&&nearTarget==='helicopter';
 const quickVehicle=driving?'exit-suv':flying?'exit-helicopter':nearSUV?'enter-suv':nearAircraft?'enter-helicopter':null;
 const btn='disabled:opacity-40 disabled:cursor-not-allowed rounded-lg border border-slate-500/70 bg-slate-950/75 px-3 py-2 text-sm hover:border-cyan-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-200';
 useEffect(()=>{
  if(!running||loading||driving||flying||interiorOpen||navOpen)setAvatarOpen(false);
 },[running,loading,driving,flying,interiorOpen,navOpen]);
 function showPanel(panel:'travel'|'settings'|'avatar'){
  watchReset.current();
  held.current.clear();
  setTravelOpen(panel==='travel'&&!travelOpen);
  setSettingsOpen(panel==='settings'&&!settingsOpen);
  setAvatarOpen(panel==='avatar'&&!avatarOpen);
 }
 function closePanels(){held.current.clear();setTravelOpen(false);setSettingsOpen(false);setAvatarOpen(false);viewport.current?.querySelector('canvas')?.focus();wake.current();}
 const garageReady=running&&!loading&&garageStatus==='ready';
 const visitGarage=garageReady&&!flying&&!vehicleBusy?()=>{if(driving){selectPin(GARAGE_STREET_APPROACH);closeNavigation();closePanels();}else if(goGarage.current()){closeNavigation();closePanels();}}:undefined;
 const garageMap={available:running?garageStatus==='ready':canPlaceTrooGarage(layout),onVisit:visitGarage};
 const garageCard=<section className="rounded-xl border border-violet-400/60 bg-[#211b38] p-3 space-y-2"><strong className="text-violet-100">TROO Garage · TROO ID district</strong><p className="text-xs text-slate-200">{!running?(canPlaceTrooGarage(layout)?'Near TROO ID on East Meridian Avenue. Start 3D to visit.':'Garage site obstructed by the published layout.'):garageStatus==='ready'?'Garage ready · eight marked parking bays.':garageStatus==='blocked'?'Garage unavailable: site obstructed by the published layout.':garageStatus==='failed'?'Garage unavailable: model could not load.':'Loading garage…'}</p>{running&&<p role="status" className="text-xs text-slate-200">TROO Imperial: {imperialNotice}</p>}<div className="flex flex-wrap gap-2"><button className={btn+' border-violet-400'} disabled={!visitGarage} onClick={visitGarage}>{driving?'Route to Garage':'Go to Garage'}</button>{running&&!driving&&<button className={btn} disabled={!imperialAvailable||loading||flying||vehicleBusy} onClick={()=>{closePanels();goCar.current('imperial');}}>Go to Imperial</button>}</div>{driving&&garageReady&&<p className="text-xs text-slate-300">GPS routes to the East Meridian Avenue entrance. Drive into the garage and park manually.</p>}</section>;
 const directory=<div className="space-y-3"><h3 className="text-lg font-semibold">Building directory</h3>{!running&&garageCard}
    <label className="block text-sm">Select building<select className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-950 p-2 text-slate-100" value={selected} onChange={e=>chooseBuilding(e.target.value)}>{VERSE_ASSETS.map(a=><option key={a.id} value={a.id}>{names[a.id]??assetDisplayName(layout,a.id)}{findPlacement(layout,a.id).enabled?'':' (in library)'}</option>)}</select></label>
    <div className="rounded-lg border border-slate-700 p-3 text-sm"><strong>{names[selected]??assetDisplayName(layout,selected)}</strong><p>{selectedPlacement?.enabled?selectedBlock?.interior?'Open ground-floor entrance':'Exterior access':'Not placed in the saved layout'}</p></div>
    <div className="flex flex-wrap gap-2"><button className={btn} disabled={!running||loading||driving||flying||vehicleBusy||!selectedPlacement?.enabled} onClick={()=>{closePanels();arrive.current(selected);}}>Go to building</button><button className={btn} disabled={!running||loading||driving||flying||vehicleBusy||!selectedPlacement?.enabled} onClick={()=>{closePanels();focus.current(selected);}}>Orbit building</button></div>
    {canEdit&&storageKey&&!publishedLayout&&selectedBlock&&<><label className="block text-sm">Building name<input className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-950 p-2 text-slate-100" value={editName} maxLength={40} disabled={!ready||running||importing} onChange={e=>setEditName(e.target.value)}/></label><button className={btn} disabled={!ready||running||importing||editName.trim()===names[selected]} onClick={()=>storeNames({...names,[selected]:editName})}>Save building name</button></>}
    {canEdit&&storageKey&&!publishedLayout&&<div className="flex flex-wrap gap-2"><button className={btn} disabled={!ready} onClick={downloadPlan}>Export names</button><label className={btn}>Restore names<input className="sr-only" type="file" accept=".json,application/json" disabled={!ready||running||importing} onChange={e=>{const file=e.currentTarget.files?.[0];if(file)void restorePlan(file);e.currentTarget.value='';}}/></label></div>}
    {planNotice&&<p role="status" className="text-sm text-cyan-100">{planNotice}</p>}{layoutError&&<p role="alert" className="text-sm text-red-200">Saved layout rejected: {layoutError}. Repair it in Green Terrain before starting 3D.</p>}
    {canEdit&&<a href="/green-terrain?world=troo-verse" className="block rounded-xl border border-amber-300 bg-amber-300 px-4 py-3 text-center font-bold text-slate-950 shadow-[0_0_20px_rgba(253,224,71,.28)]">Move / add buildings · Open World Editor →</a>}
    <p className="text-xs text-slate-400">{publishedLayout?'Showing the published city layout.':'Showing the available city layout.'} Existing service operations and member ownership remain in original TROO Town.</p>
   </div>;
 const avatarPanel=!driving&&!flying&&<section className="rounded-xl border border-violet-400/40 bg-[#102338]/90 p-3 space-y-2">
   <label className="block text-sm font-semibold text-cyan-100">Your Agency avatar<select className="mt-1 w-full rounded-lg border border-cyan-700 bg-[#081522] p-2 text-slate-100" value={avatarId} onChange={e=>{chooseAvatar(e.target.value);if(e.target.value)chooseMode('third');}}><option value="">No character selected</option>{avatarChoices.map(a=><option key={a.id} value={a.id} disabled={a.byteLength>MAX_WALKING_AVATAR_BYTES}>{a.name}{a.byteLength>MAX_WALKING_AVATAR_BYTES?' (too large for city)':''}</option>)}</select></label>
   {avatarChoices.length>0&&<p className="text-xs text-slate-300">Select a saved avatar or outfit from Your Agents. Additional outfits must be saved there first.</p>}
    {avatarCatalogNotice&&<p role="status" className="text-xs text-slate-300">{avatarCatalogNotice}</p>}
   {avatarNotice&&<p role="status" className="text-xs text-cyan-200">{avatarNotice}</p>}
   {avatarId&&mode!=='third'&&<p className="text-xs text-slate-300">Choose Third-person camera to see this character.</p>}

   <div className="flex flex-wrap gap-2">
    <button type="button" className={btn} onClick={()=>{avatarCatalogLoaded.current=false;setAvatarCatalogRevision(v=>v+1);}}>Refresh characters</button>
    {avatarId&&mode!=='third'&&<button type="button" className={btn} onClick={()=>chooseMode('third')}>Third person</button>}
   </div>
  </section>;
 const travelPanel=<div className="space-y-2">{garageCard}  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-700 bg-[#101d29] p-3"><div className="flex flex-wrap gap-2">{([['orbit','Orbit'],['first','First person'],['third','Third-person camera']] as const).map(([value,label])=><button key={value} className={`${btn} ${mode===value?'border-cyan-300 bg-cyan-950 text-cyan-100':''}`} aria-pressed={mode===value} disabled={driving||flying||vehicleBusy} onClick={()=>chooseMode(value)}>{label}</button>)}</div><p className="text-xs text-slate-300">{mode==='orbit'?'Entire city · drag to orbit · scroll to zoom':mode==='third'?'City follow camera · your selected Agency character':'Walk the expanded city at human eye level'}</p></div>
  {avatarPanel}
  {running&&!loading&&!driving&&!flying&&<section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-cyan-700/70 bg-[#10232c] p-3"><div><strong>TROO Airport</strong><p className="text-xs text-slate-300">Open pedestrian apron · aircraft viewing for all visitors · operating vehicles for approved members only</p></div><div className="flex flex-wrap gap-2"><button className={btn} disabled={vehicleBusy||!findPlacement(layout,'airport').enabled} onClick={()=>arrive.current('airport')}>Terminal</button><button className={btn} disabled={vehicleBusy||!findPlacement(layout,'airport').enabled} onClick={()=>goAircraft.current()}>View airplane</button><button className={btn} disabled={vehicleBusy} onClick={()=>goHeli.current()}>View helicopter</button></div></section>}
  {running&&!loading&&!sentinelRidingUI&&!sentinelBoardingUI&&<section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-cyan-800/60 bg-[#101d29] p-3"><div><strong>Member vehicles · {MEMBER_CAR_NAMES[activeCarId]}</strong><p className="text-xs text-slate-300">{canDrive?'Approved member driving · connected city streets':'Visitors may walk and view vehicles. Driving requires sign-in and an active, approved member account.'}</p>{!canDrive&&<a href="/?auth=login&returnTo=%2Ftroo-verse" className="mt-1 inline-block text-sm font-semibold text-cyan-200 underline">Sign in to drive</a>}{vehicleNotice&&<p role="status" className="mt-1 text-xs text-cyan-200">{vehicleNotice}</p>}</div><div className="flex flex-wrap gap-2">{driving?<><button className={btn}
     aria-pressed={cockpit}
     onClick={()=>{
      cockpitRef.current=!cockpitRef.current;
      setCockpit(cockpitRef.current);
      centerLook.current();
      wake.current();
     }}>
     {cockpit?'Exterior camera':'Cockpit camera'}
    </button><button className={btn} onClick={()=>leaveCar.current()}>Exit vehicle</button></>:<><button className={btn} disabled={vehicleBusy||flying} onClick={()=>{closePanels();goCar.current('suv');}}>Go to SUV</button><button className={btn} disabled={flying||vehicleBusy||mode==='orbit'||!memberCarNear||!canEnterVehicle(view,car,canDrive)} onClick={()=>{closePanels();enterCar.current();}}>{vehicleBusy?'Preparing vehicle…':'Enter '+MEMBER_CAR_NAMES[activeCarId]}</button></>}</div></section>}
  {running&&!loading&&driving&&!chauffeuredPassenger&&<section className="rounded-xl border border-cyan-500/70 bg-[#10232c] p-3"><div className="flex items-center justify-between gap-3"><div><h2 className="font-semibold text-cyan-100">{MEMBER_CAR_NAMES[activeCarId]} · TROO GPS</h2><p className="text-xs text-slate-300">Choose a building, airport terminal or helicopter helipad here or on the cockpit display. Select the dashboard display to open the map.</p></div><button className={btn} disabled={!gpsId} onClick={()=>{selectDestination('');wake.current();}}>Clear route</button></div><div className="mt-2 flex flex-wrap gap-2"><button className={btn} onClick={openNavigation}>Open navigation map</button>{autoActive||autoPending?<button className="rounded-lg border border-amber-300 px-3 py-2 text-sm font-bold text-amber-100" onClick={()=>autoStop.current()}>Stop autopilot</button>:<button className="rounded-lg bg-cyan-300 px-3 py-2 text-sm font-bold text-slate-950 disabled:opacity-40" disabled={!gps||Math.abs(car.speed)>.3} onClick={()=>autoStart.current()}>Engage autopilot</button>}</div>{autoNotice&&<p role="status" className="mt-2 text-sm text-cyan-200">{autoNotice}</p>}<label className="mt-2 block text-sm">Destination<select className="mt-1 w-full rounded-lg border border-cyan-800 bg-[#06141e] p-2 text-cyan-100" value={gpsId} onChange={e=>{if(e.target.value!==MAP_PIN_DESTINATION)selectDestination(e.target.value);wake.current();}}><option value="">Choose a destination</option>{gpsId===MAP_PIN_DESTINATION&&<option value={MAP_PIN_DESTINATION}>Selected map pin</option>}{gpsDestinations(layout,names).map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label>{gps?<div className="mt-2 flex flex-wrap items-center justify-between gap-2"><strong className="text-lg text-[#89f7cf]">{gps.instruction}</strong><span className="text-sm">{Math.round(gps.distance)} m · {gps.name}</span></div>:gpsId?<p className="mt-2 text-sm text-amber-200">No clear route from this position. Return to the road.</p>:null}</section>}
  {running&&!loading&&<section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-cyan-800/60 bg-[#101d29] p-3"><div><strong>Airport · Luxury helicopter</strong><p className="text-xs text-slate-300">{flying?'↑/↓ altitude · ←/→ turn · F forward · B reverse · Q/E strafe':canDrive?'Approved member flight access · take off and land on clear ground or supported rooftops.':'Flying requires sign-in and an active, approved member account.'}</p>{flightNotice&&<p role="status" className="text-xs text-cyan-200">{flightNotice}</p>}</div><div className="flex flex-wrap gap-2">{flying?<><button className={btn} onClick={()=>{flightCockpitRef.current=!flightCockpitRef.current;setFlightCockpit(flightCockpitRef.current);wake.current();}}>{flightCockpit?'Exterior camera':'Pilot camera'}</button><button className={btn} onClick={()=>leaveHeli.current()}>Exit helicopter</button></>:<><button className={btn} disabled={driving||vehicleBusy} onClick={()=>goHeli.current()}>Visit helicopter</button><button className={btn} disabled={driving||vehicleBusy||mode==='orbit'||!boardable} onClick={()=>{closePanels();enterHeli.current();}}>Enter helicopter</button></>}</div></section>}


{directory}</div>;
 // Reuse the keyboard input set so touch movement follows the same collision,
 // steering, flight and autopilot safety paths as desktop movement.
 const padOrbit=!driving&&!flying&&mode==='orbit';
 const padUp=flying?'f':padOrbit?'r':'arrowup',padDown=flying?'b':padOrbit?'f':'arrowdown';
 function padButton(key:string,label:string,Icon:typeof ChevronUp,extraClass=''){
  const release=()=>{
   touchMovement.current.delete(key);
   held.current.delete(key);
  };
  const press=()=>{if(driving)autoStop.current('Manual takeover · autopilot disengaged.');held.current.add(key);};
  return <button key={key} type="button" aria-label={label} title={label} disabled={vehicleBusy} className={'flex h-12 w-12 items-center justify-center rounded-xl border border-cyan-200/40 bg-slate-950/65 text-cyan-50 shadow-md backdrop-blur-sm touch-none select-none active:scale-95 active:border-cyan-200 active:bg-cyan-700/80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-200 disabled:opacity-40 sm:h-14 sm:w-14 '+extraClass}
   onPointerDown={e=>{if(e.button!==0)return;e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId);
    if((e.pointerType==='touch'||e.pointerType==='pen')&&
       !driving&&!flying&&!padOrbit&&
       (key==='arrowup'||key==='arrowdown')){
     touchMovement.current.add(key);
    }
    press();}} onPointerUp={release} onPointerCancel={release} onLostPointerCapture={release}
   onKeyDown={e=>{if(e.key===' '||e.key==='Enter'){e.preventDefault();press();}}} onKeyUp={e=>{if(e.key===' '||e.key==='Enter'){e.preventDefault();release();}}} onBlur={release}><Icon aria-hidden="true" className="h-7 w-7" strokeWidth={2.5}/></button>;
 }
 const directionalPad=<div aria-label="Directional pad" role="group" className="absolute bottom-3 right-3 z-20 flex items-end gap-2 sm:bottom-4 sm:right-4" onContextMenu={e=>e.preventDefault()}>
  {flying&&<div aria-label="Flight altitude" role="group" className="flex flex-col items-center gap-1">{padButton('arrowup','Ascend',Plus)}<span className="text-[10px] font-semibold text-cyan-100 drop-shadow">ALT</span>{padButton('arrowdown','Descend',Minus)}</div>}
  {!driving&&!flying&&!interiorOpen&&
   mode==='third'&&avatarId&&!view.interior?.startsWith('Rooftop')&&
   <button type="button" aria-label="Jump"
    disabled={vehicleBusy}
    className="h-12 rounded-xl border border-cyan-300/60 bg-slate-950/75 px-3 text-sm font-semibold text-cyan-100 shadow-lg backdrop-blur touch-none active:bg-cyan-700 sm:h-14"
    onClick={()=>{jumpRequest.current=true;wake.current();}}>
    Jump
   </button>}
  <div className="grid grid-cols-3 gap-1">
   {padButton(padUp,padOrbit?'Zoom in':flying?'Fly forward':driving?'Drive forward':'Walk forward',ChevronUp,'col-start-2 row-start-1')}
   {padButton('arrowleft',padOrbit?'Orbit left':driving?'Steer left':'Turn left',ChevronLeft,'col-start-1 row-start-2')}
   {padButton(padDown,padOrbit?'Zoom out':flying?'Fly backward':driving?'Brake or reverse':'Walk backward',ChevronDown,'col-start-2 row-start-2')}
   {padButton('arrowright',padOrbit?'Orbit right':driving?'Steer right':'Turn right',ChevronRight,'col-start-3 row-start-2')}
  </div>
 </div>;
 return <div className="space-y-4">
  {!running&&!autoEnter&&<VerseGraphicsPanel value={graphics} onChange={setQuality} brightness={brightness} fogDensity={fogDensity} onBrightness={v=>{setBrightness(v);visual.current.brightness=v;invalidate.current();}} onFog={v=>{setFogDensity(v);visual.current.fogDensity=v;invalidate.current();}} notice={graphicsNotice}/>}
  {!running&&!autoEnter&&<button className={btn} onClick={openNavigation}>Open city / world map</button>}
  <div className={(running&&expanded?"fixed inset-0 z-[90]":"relative rounded-2xl border border-cyan-900/80")+" overflow-hidden bg-[#0e1c26] shadow-2xl"}>
   <div ref={viewport} className={running?(expanded?'relative h-[100dvh] w-full':'relative h-[72svh] min-h-[340px] sm:h-[min(82vh,900px)] w-full'):'hidden'}/>
   {entryPending&&!running&&<div role="status" className="flex min-h-[72svh] flex-col items-center justify-center gap-3 p-6 text-center"><span className="h-9 w-9 animate-spin rounded-full border-2 border-cyan-900 border-t-cyan-300"/><strong className="text-lg text-cyan-100">Entering TROO-VERSE…</strong></div>}
    {autoEnter&&!entryPending&&!running&&<div className="flex min-h-[60svh] flex-col items-center justify-center gap-4 p-6 text-center">
     <h2 className="text-xl font-semibold text-cyan-100">TROO-VERSE</h2>
     {failed&&<p role="alert" className="max-w-md text-sm text-amber-200">{failed}</p>}
     {layoutError&&<p role="alert" className="max-w-md text-sm text-amber-200">The published city layout could not be loaded.</p>}
     <div className="flex flex-wrap justify-center gap-2"><button className="rounded-lg bg-cyan-300 px-5 py-3 font-semibold text-slate-950 disabled:opacity-40" disabled={!ready||!layoutReady||!graphicsReady||Boolean(layoutError)} onClick={()=>startWorld(false)}>Enter 3D world</button><button className={btn} onClick={openNavigation}>Open city map</button></div>
     <details className="w-full max-w-xl text-left"><summary className="cursor-pointer text-sm text-slate-300">Graphics settings</summary><div className="mt-3"><VerseGraphicsPanel value={graphics} onChange={setQuality} brightness={brightness} fogDensity={fogDensity} onBrightness={v=>{setBrightness(v);visual.current.brightness=v;invalidate.current();}} onFog={v=>{setFogDensity(v);visual.current.fogDensity=v;invalidate.current();}} notice={graphicsNotice}/></div></details>
    </div>}
    {!autoEnter&&!running&&<div className="flex min-h-72 flex-col items-center justify-center gap-4 p-5 text-center"><p className="text-xs text-amber-200">If this computer has experienced a GPU crash, use the map instead of starting 3D.</p><button className="rounded-lg bg-cyan-300 px-5 py-3 font-semibold text-slate-950 hover:bg-cyan-200" disabled={!ready||!layoutReady||importing||Boolean(layoutError)} onClick={()=>startWorld(false)}>Explore populated city in 3D</button><p className="text-lg font-medium text-slate-100">Explore the expanded TROO-VERSE</p><p className="max-w-md text-sm text-slate-300">Explore the city on foot. Approved members can also drive and fly. Select a service building to open its existing service or showroom. The 3D view loads only when you choose to start. If this device previously experienced a GPU crash, do not start 3D on it; use the district map instead.</p>{failed&&<p role="alert" className="max-w-md text-sm text-amber-200">{failed}</p>}</div>}
   {running&&<><div className="pointer-events-none absolute left-2 top-14 max-w-[calc(100%-8rem)] sm:max-w-[60%] rounded-lg border border-white/20 bg-slate-950/75 px-3 py-2 text-sm"><strong>{loading?progress:flying?'Luxury helicopter · '+Math.round(aircraft.altitude)+' m altitude':driving?(sentinelRidingUI?'TROO Sentinel':MEMBER_CAR_NAMES[activeCarId])+' · '+Math.round(Math.abs(car.speed)*2.23694)+' mph':mode==='orbit'?'TROO-VERSE · '+layout.placements.filter(p=>p.enabled).length+' buildings':view.interior??'TROO-VERSE'}</strong><p className="mt-1 text-xs text-cyan-200">{loading?'':timeLabel}</p><p className="mt-1 text-xs text-slate-300">{loading?'Preparing complete city before rendering.':flying?flightStatus:driving?(blocked?'Road edge or obstacle · reverse and steer onto the road':gps?.instruction??'W drive · S boost · ↓ brake/reverse · A/D steer'):mode==='orbit'?'All prepared original models loaded together.':view.interior?.startsWith('Rooftop')?'Rooftop · stay inside the safe roof edge or reboard the helicopter.':view.interior?'Walk through the open entrance to exit.':'Walk to an open entrance or choose a building on the map.'}</p></div><div className="absolute right-2 top-2 z-20 flex flex-row gap-1 sm:gap-2"><button className={btn+' !px-2 sm:!px-3'} disabled={loading||driving||flying||vehicleBusy} onClick={()=>reset.current()}>Reset</button><button aria-label={expanded?"Restore view":"Expand view"} className={btn+' !px-2 sm:!px-3'} onClick={()=>{closePanels();setExpanded(v=>!v);}}>{expanded?"Restore":"Expand"}<span className="hidden sm:inline"> view</span></button><button className={btn+' !px-2 sm:!px-3'} onClick={leaveWorld}>Exit 3D</button></div></>}
   {running&&!loading&&(driving||flying)&&<div aria-label="Vehicle speedometer" className="pointer-events-none absolute right-2 top-14 z-10 rounded-xl border border-cyan-400/40 bg-slate-950/80 px-3 py-2 text-right shadow-lg backdrop-blur"><span className="text-3xl font-bold tabular-nums text-white">{Math.round(Math.abs(flying?aircraft.speed:car.speed)*2.23694)}</span> <span className="text-xs text-cyan-200">MPH</span>{flying&&<p className="text-xs text-cyan-100">{Math.round(aircraft.altitude)} m ALT</p>}</div>}
   {running&&!loading&&<button type="button" className={btn+' absolute left-2 top-2 z-20 !px-2 sm:!px-3'} aria-expanded={travelOpen} aria-label="Travel and vehicles" onClick={()=>showPanel('travel')}>Travel</button>}
   {running&&!loading&&!driving&&!flying&&!vehicleBusy&&!navOpen&&!interiorOpen&&
    <button type="button"
     aria-label="Choose your Agency avatar"
     aria-expanded={avatarOpen}
     className={btn+' absolute bottom-[7.75rem] right-16 z-20 border-violet-400/70 bg-[#102338]/90 backdrop-blur !px-3 sm:bottom-[9rem] sm:right-[4.5rem]'}
     onClick={()=>showPanel('avatar')}>
     Avatar
    </button>}
   {running&&!loading&&!driving&&!flying&&!vehicleBusy&&
    !interiorOpen&&!travelOpen&&!settingsOpen&&!avatarOpen&&
    !navOpen&&mode==='third'&&avatarId&&
    <button type="button"
     aria-label={watchOpen?'Close smartwatch':'Activate smartwatch hologram'}
     aria-expanded={watchOpen}
     title="Smartwatch · H"
     className={btn+' absolute bottom-[7.75rem] right-[9.5rem] z-20 border-cyan-400/70 bg-[#102338]/90 backdrop-blur !px-3 sm:bottom-[9rem] sm:right-[10rem]'}
     onClick={()=>watchToggle.current()}>
     {watchOpen?'Close watch':'Watch'}
    </button>}
   {running&&!loading&&!travelOpen&&!navOpen&&<button type="button" aria-label="Graphics settings" title="Settings" aria-expanded={settingsOpen} className={'absolute bottom-[7.75rem] right-3 z-20 flex h-11 w-11 items-center justify-center text-cyan-50 drop-shadow-[0_2px_4px_rgba(0,0,0,0.95)] hover:text-cyan-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-200 sm:bottom-[9rem] sm:right-4 '+(settingsOpen?'text-cyan-300':'')} onClick={()=>showPanel('settings')}><Settings aria-hidden="true" className="h-8 w-8" strokeWidth={2}/></button>}
   {running&&!loading&&!chauffeuredPassenger&&!travelOpen&&!settingsOpen&&!avatarOpen&&!watchOpen&&!navOpen&&directionalPad}
   {running&&!loading&&(travelOpen||settingsOpen||avatarOpen)&&<aside aria-label={avatarOpen?'Choose avatar':travelOpen?'Travel and vehicles':'Graphics settings'} className={'absolute z-30 max-h-[70%] w-[min(94%,420px)] overflow-auto rounded-2xl border border-cyan-400/40 bg-[#0b172b]/95 p-2 shadow-xl backdrop-blur-xl '+(travelOpen?'left-2 top-14':avatarOpen?'right-2 top-14':'right-2 bottom-16')}>
    <div className="sticky top-0 z-10 mb-2 flex items-center justify-between rounded-lg bg-[#102338] p-2"><strong>{avatarOpen?'Your Agency character':travelOpen?'Travel & vehicles':'Graphics settings'}</strong><button className={btn} onClick={closePanels}>Close</button></div>
    {avatarOpen?avatarPanel:travelOpen?travelPanel:<><VerseGraphicsPanel value={graphics} onChange={setQuality} brightness={brightness} fogDensity={fogDensity} onBrightness={v=>{setBrightness(v);visual.current.brightness=v;invalidate.current();}} onFog={v=>{setFogDensity(v);visual.current.fogDensity=v;invalidate.current();}} notice={graphicsNotice}/><div className="mt-2 flex flex-wrap gap-2 rounded-xl border border-cyan-900/70 bg-[#102338] p-2"><button className={btn} onClick={()=>{const v=!freeLook;setFreeLook(v);visual.current.freeLook=v;centerLook.current();}} aria-pressed={freeLook}>Free look {freeLook?'ON':'OFF'}</button>{(driving||flying)&&<button className={btn} onClick={()=>centerLook.current()}>Center view</button>}</div></>}
   </aside>}
   {!entryPending&&!loading&&<VerseNavHud showMini={running} garage={garageMap} layout={layout} names={names} position={view} heading={view.heading} open={navOpen} onOpen={openNavigation} onClose={closeNavigation} driving={driving&&!chauffeuredPassenger} canEdit={canEdit} storageKey={layoutStorageKey} gps={gps} destination={driving?gpsId:selected} pin={chauffeurPickupGuide?.point??pin} onDestination={id=>{if(chauffeuredPassenger)return;if(driving)selectDestination(id);else{chooseBuilding(id);if(findPlacement(layout,id)?.enabled){setHudTarget(id);setDismissed(null);}}}} onPin={point=>{if(!chauffeuredPassenger)selectPin(point);}} onClear={()=>{if(!chauffeuredPassenger)selectDestination('');}} onStart={()=>autoStart.current()} onStop={()=>autoStop.current()} autoActive={autoActive} autoPending={autoPending} notice={autoNotice} speed={car.speed}/>}
  {running&&!loading&&!interiorOpen&&!travelOpen&&!settingsOpen&&!avatarOpen&&!navOpen&&!watchOpen&&
   (sentinelNear||sentinelBoardingUI||sentinelRidingUI)&&
   <div aria-label="Sentinel passenger service" className="absolute bottom-5 left-1/2 z-30 w-[min(90%,360px)] -translate-x-1/2 rounded-2xl border border-cyan-300/60 bg-[#0b172b]/95 p-4 shadow-xl backdrop-blur-xl">
    <p className="text-sm font-semibold text-cyan-200">TROO Sentinel · Ace &amp; Brent</p>
    {sentinelNear&&!sentinelBoardingUI&&!sentinelRidingUI&&<button type="button" disabled={vehicleBusy} className="mt-2 w-full rounded-lg bg-cyan-300 px-3 py-3 font-bold text-slate-950 disabled:opacity-50" onClick={()=>enterSentinel.current()}>Enter rear seat</button>}
    {sentinelBoardingUI&&<><p role="status" className="mt-2 text-sm">Preparing rear passenger service…</p>{sentinelCancelUI&&<button type="button" className={btn+' mt-2 w-full'} onClick={()=>cancelSentinelBoard.current()}>Cancel boarding</button>}</>}
    {sentinelRidingUI&&<>{sentinelReadyUI&&<label className="mt-2 block text-sm">Choose destination<select aria-label="Sentinel destination" className="mt-2 w-full rounded-lg border border-cyan-400/60 bg-slate-950 p-3" value="" onChange={e=>{if(e.target.value)sentinelDestination.current(e.target.value);}}>
     <option value="">Where are we going?</option>{gpsDestinations(layout,names).map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label>}
     <button type="button" className={btn+' mt-3 w-full'} onClick={()=>sentinelExit.current()}>Request safe exit</button></>}
   </div>}
  {running&&!loading&&chauffeuredPassenger&&driving&&!interiorOpen&&!travelOpen&&!settingsOpen&&!navOpen&&<button type="button" aria-pressed={convoyView} className={btn+' absolute right-3 top-16 z-30 border-cyan-300/70 bg-slate-950/90'} onClick={()=>{const next=!convoyView;convoyViewRef.current=next;setConvoyView(next);centerLook.current();invalidate.current();}}>{convoyView?'Cabin view':'Cinematic convoy view'}</button>}
  {securityNotice&&running&&!loading&&!interiorOpen&&
   <div role="status" className="pointer-events-none absolute left-1/2 top-28 z-20 max-w-[75%] -translate-x-1/2 rounded-lg border border-violet-400/50 bg-slate-950/85 px-3 py-2 text-center text-xs text-violet-100 shadow-lg backdrop-blur-md">{securityNotice}</div>}
  {chauffeurNotice&&running&&!loading&&(!driving||(chauffeuredPassenger&&Math.abs(car.speed)<.01))&&!flying&&!interiorOpen&&
    <div role="status" className="pointer-events-none absolute left-1/2 top-16 z-20 max-w-[75%] -translate-x-1/2 rounded-lg border border-cyan-400/50 bg-slate-950/85 px-3 py-2 text-center text-xs text-cyan-100 shadow-lg backdrop-blur-md">{chauffeurNotice}
      {chauffeurPickupGuide&&
       <div className="mt-1 font-semibold text-cyan-300">
        {chauffeurPickupGuide.distance<=2
         ?'Pickup point reached'
         :`Pickup waypoint · ${chauffeurPickupGuide.distance} m ${chauffeurPickupGuide.direction}`}
       </div>}
     </div>}
    {chauffeuredPassenger&&running&&!loading&&
     (chauffeurDestinationReady||chauffeurDestinationBusy)&&
     !travelOpen&&!settingsOpen&&!navOpen&&
     <div className="absolute bottom-5 left-1/2 z-30 w-[min(90%,360px)] -translate-x-1/2 rounded-2xl border border-cyan-300/60 bg-[#0b172b]/90 p-4 shadow-[0_0_24px_rgba(34,211,238,.14)] backdrop-blur-xl">
      <p className="text-xs font-semibold text-cyan-300">Camille</p>
      <label className="mt-1 block text-lg font-semibold text-white">
       {chauffeurRecoveryReady
        ?'Where should we reroute?'
        :'Where are we going?'}
       <select
        aria-label="Choose your chauffeur destination"
        className="mt-3 w-full rounded-lg border border-cyan-500/40 bg-slate-950/90 p-3 text-sm text-cyan-50"
        value=""
        disabled={chauffeurDestinationBusy}
        onChange={event=>chooseChauffeurDestination.current(event.target.value)}>
        <option value="">
         {chauffeurDestinationBusy
          ?'Preparing your route…'
          :'Choose destination'}
        </option>
        {gpsDestinations(layout,names).map(destination=>
         <option key={destination.id} value={destination.id}>
          {destination.name}
         </option>
        )}
       </select>
      </label>

      {chauffeurStopAvailable&&
       <button type="button"
        disabled={chauffeurDestinationBusy||chauffeurStopPending}
        className="mt-3 w-full rounded-lg border border-cyan-400/60 bg-slate-950/70 px-3 py-2 text-sm font-semibold text-cyan-100 disabled:opacity-40"
        onClick={()=>requestChauffeurSafeExit.current()}>
        Request safe exit
       </button>}

      {chauffeurRecoveryReady&&chauffeurServicePaused&&
       <button type="button"
        className="mt-2 w-full rounded-lg border border-cyan-400/60 px-3 py-2 text-sm font-semibold text-cyan-100"
        onClick={()=>resumeChauffeurDoorService.current()}>
        Resume Camille
       </button>}
     </div>}

    {chauffeurServicePaused&&!chauffeurRecoveryReady&&
     running&&!loading&&!watchOpen&&!travelOpen&&
     !settingsOpen&&!avatarOpen&&!navOpen&&!interiorOpen&&
     <div className="absolute bottom-[9rem] left-1/2 z-30 w-[min(80%,280px)] -translate-x-1/2 rounded-xl border border-cyan-300/60 bg-[#0b172b]/90 p-2 shadow-lg backdrop-blur-xl sm:bottom-5">
      <button type="button"
       className="w-full rounded-lg bg-cyan-300 px-3 py-3 text-sm font-bold text-slate-950"
       onClick={()=>resumeChauffeurDoorService.current()}>
       Resume Camille
      </button>
     </div>}

    {chauffeuredPassenger&&running&&!loading&&
     chauffeurStopAvailable&&
     !chauffeurDestinationReady&&!chauffeurDestinationBusy&&
     !chauffeurExitReady&&!travelOpen&&!settingsOpen&&!navOpen&&
     <button
      type="button"
      disabled={chauffeurStopPending}
      className="absolute bottom-5 left-1/2 z-30 -translate-x-1/2 rounded-xl border border-cyan-400/60 bg-[#0b172b]/90 px-4 py-3 text-sm font-semibold text-cyan-100 shadow-lg backdrop-blur-xl disabled:opacity-60"
      onClick={()=>requestChauffeurSafeExit.current()}>
      {chauffeurStopPending
       ?'Finding a safe stop…'
       :'Request stop & exit'}
     </button>}

    {chauffeurExitReady&&chauffeuredPassenger&&
     running&&!loading&&!travelOpen&&!settingsOpen&&!navOpen&&
     <div className="absolute bottom-5 left-1/2 z-30 w-[min(80%,280px)] -translate-x-1/2 rounded-xl border border-cyan-300/60 bg-[#0b172b]/90 p-2 shadow-lg backdrop-blur-xl">
      <button type="button"
       className="w-full rounded-lg bg-cyan-300 px-3 py-3 text-sm font-bold text-slate-950"
       onClick={()=>exitChauffeur.current()}>
       Exit TROO Imperial
      </button>
     </div>}

    {chauffeurBoardable&&running&&!loading&&!chauffeuredPassenger&&
     !watchOpen&&!travelOpen&&!settingsOpen&&!avatarOpen&&!navOpen&&!interiorOpen&&
     <div className="absolute bottom-[9rem] left-1/2 z-30 w-[min(76%,280px)] -translate-x-1/2 rounded-xl border border-cyan-300/60 bg-[#0b172b]/95 p-2 shadow-lg backdrop-blur sm:bottom-5">
      <button type="button"
       disabled={vehicleBusy}
       className="w-full rounded-lg bg-cyan-300 px-3 py-2 font-bold text-slate-950 disabled:opacity-50"
       onClick={()=>boardChauffeur.current()}>
       {vehicleBusy?'Preparing rear seat…':'Enter rear seat'}
      </button>
     </div>}
    {quickVehicle&&!sentinelNear&&!sentinelBoardingUI&&!sentinelRidingUI&&!travelOpen&&!settingsOpen&&!avatarOpen&&!navOpen&&!interiorOpen&&(quickVehicle!=='exit-suv'||Math.abs(car.speed)<.25)&&!chauffeuredPassenger&&!chauffeurServicePaused&&<div aria-label="Vehicle interaction" className="absolute bottom-[9rem] left-1/2 z-20 w-[min(76%,280px)] -translate-x-1/2 rounded-xl border border-cyan-300/60 bg-[#0b172b]/95 p-2 text-center text-sm shadow-lg backdrop-blur sm:bottom-5">
    <button type="button" className="w-full rounded-lg bg-cyan-300 px-3 py-2 font-bold text-slate-950 disabled:opacity-50" disabled={vehicleBusy||((quickVehicle==='enter-suv'||quickVehicle==='enter-helicopter')&&!canDrive)||(quickVehicle==='enter-helicopter'&&!boardable)||(quickVehicle==='exit-suv'&&Math.abs(car.speed)>=.25)} onClick={()=>{closePanels();if(quickVehicle==='enter-suv')enterCar.current();else if(quickVehicle==='enter-helicopter')enterHeli.current();else if(quickVehicle==='exit-suv')leaveCar.current();else leaveHeli.current();}}>{vehicleBusy?'Preparing vehicle…':quickVehicle==='enter-suv'?'Enter '+MEMBER_CAR_NAMES[activeCarId]:quickVehicle==='enter-helicopter'?'Enter helicopter':quickVehicle==='exit-suv'?'Exit '+MEMBER_CAR_NAMES[activeCarId]:'Exit helicopter'}</button>
    {quickVehicle==='exit-helicopter'&&<p className="mt-1 text-xs text-slate-200">Land on a clear surface before exiting.</p>}
    {(quickVehicle==='enter-suv'||quickVehicle==='enter-helicopter')&&!canDrive&&<p className="mt-1 text-xs text-slate-300">Approved member access required.</p>}
    {(quickVehicle.includes('suv')?vehicleNotice:flightNotice)&&!/^(Drive all connected|Drive connected streets|↑ ascend|Vehicle parked)/.test(quickVehicle.includes('suv')?vehicleNotice:flightNotice)&&<p role="status" className="mt-1 text-xs text-slate-200 max-h-16 overflow-auto">{quickVehicle.includes('suv')?vehicleNotice:flightNotice}</p>}
   </div>}
   {hudVisible&&!chauffeurBoardable&&!chauffeuredPassenger&&!chauffeurServicePaused&&!quickVehicle&&!travelOpen&&!settingsOpen&&!avatarOpen&&!navOpen&&<aside aria-label="World interaction" className="absolute bottom-[10.5rem] left-1/2 z-10 max-h-[44%] lg:bottom-4 lg:max-h-[60%] overflow-y-auto w-[min(92%,420px)] -translate-x-1/2 rounded-2xl border border-cyan-300/70 bg-[#0b1631]/90 p-4 text-white shadow-[0_0_24px_rgba(34,211,238,.25)] backdrop-blur-xl">
    <div className="flex items-start justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-[.18em] text-violet-300">{activeHud==='helicopter'?'Flight operations':activeHud==='airport'?'TROO international airport':'Building access'}</p><h3 className="text-xl font-semibold text-cyan-100">{activeHud==='helicopter'?'Luxury helicopter':activeHud==='sovereign'?'TROO ID':names[activeHud!]??assetDisplayName(layout,activeHud!)}</h3></div><button className={btn} aria-label="Close interaction" onClick={()=>{setDismissed(activeHud);setHudTarget(null);}}>×</button></div>
    {activeHud==='helicopter'?<div className="mt-2 space-y-2"><p className="text-sm text-slate-200">{flightNotice||(boardable?'Ready to board.':canDrive?'Visit the parked helicopter to board.':'Flying requires an approved member account.')}</p><div className="flex gap-2"><button className={btn} disabled={vehicleBusy} onClick={()=>goHeli.current()}>Visit helicopter</button><button className="flex-1 rounded-lg bg-cyan-300 px-4 py-2 font-bold text-slate-950 shadow-lg disabled:opacity-40" disabled={vehicleBusy||mode==='orbit'||!boardable} onClick={()=>{closePanels();enterHeli.current();}}>Enter helicopter</button></div></div>
    :activeHud==='airport'?<div
      className="mt-3 space-y-3"
      onFocusCapture={()=>held.current.clear()}
      onPointerDownCapture={()=>held.current.clear()}
    >
      <button
        type="button"
        disabled={!canEnterPassengerTerminal()}
        onClick={enterPassengerTerminal}
        className="block w-full rounded-xl border border-cyan-300 bg-cyan-300 px-4 py-3 font-bold text-slate-950 disabled:opacity-40"
      >
        Enter passenger terminal
      </button>

      {!canEnterPassengerTerminal()&&(
        <p className="text-xs text-cyan-200">
          Approach the central passenger entrance.
        </p>
      )}

      <button
        type="button"
        className={btn}
        onClick={()=>arrive.current('airport')}
      >
        Go to entrance
      </button>

      <details className="rounded-lg border border-slate-700 p-3">
        <summary className="cursor-pointer text-sm text-cyan-200">
          Departures
        </summary>
        <div className="mt-3">
          <VerseDepartures canEdit={canEdit}/>
        </div>
      </details>
    </div>
    :activeHud==='sovereign'?<div
      className="space-y-3"
      data-troo-enterprise-interaction
      onFocusCapture={()=>held.current.clear()}
      onPointerDownCapture={()=>held.current.clear()}
    >
      <p className="text-sm text-slate-200">
        Explore the TROO ID reception and interactive
        enterprise workstation.
      </p>

      <button
        type="button"
        disabled={
          nearTarget!=='sovereign'||
          mode==='orbit'||vehicleBusy||
          (findPlacement(layout,'sovereign').scale??1)!==1
        }
        onClick={enterTrooId}
        className="block w-full rounded-xl border border-cyan-300 bg-cyan-300 px-4 py-3 font-bold text-slate-950 shadow-[0_0_22px_rgba(34,211,238,.35)] disabled:opacity-40"
      >
        Enter TROO ID
      </button>

      {nearTarget!=='sovereign'&&(
        <p className="text-xs text-cyan-200">
          Approach the building entrance to enter.
        </p>
      )}
      <button
        className={btn}
        onClick={()=>arrive.current('sovereign')}
      >
        Walk to entrance
      </button>
      <a
        href={SERVICE_ENTRANCES.sovereign.href}
        className="block rounded-xl border border-violet-400/40 bg-violet-500/10 px-4 py-3 text-center text-sm font-semibold text-violet-200 hover:bg-violet-500/20"
      >
        Enter Sovereign ID showroom →
      </a>
    </div>
    :activeHud==='smart-trust'?<div
      className="mt-3 space-y-3"
      onFocusCapture={()=>held.current.clear()}
      onPointerDownCapture={()=>held.current.clear()}
    >
      <p className="text-sm text-slate-200">
        Explore the Smart Trust headquarters
        and ground-floor reception.
      </p>

      <button
        type="button"
        disabled={!canEnterSmartTrust()}
        onClick={enterSmartTrust}
        className="block w-full rounded-xl border border-cyan-300 bg-cyan-300 px-4 py-3 font-bold text-slate-950 shadow-[0_0_22px_rgba(34,211,238,.35)] disabled:opacity-40"
      >
        Enter Smart Trust HQ
      </button>

      {!canEnterSmartTrust()&&(
        <p className="text-xs text-cyan-200">
          Approach the west-facing reception entrance.
        </p>
      )}

      <button
        type="button"
        className={btn}
        onClick={()=>arrive.current('smart-trust')}
      >
        Walk to entrance
      </button>
    </div>
    :activeHud==='nft'?<div
      className="mt-3 space-y-3"
      onFocusCapture={()=>held.current.clear()}
      onPointerDownCapture={()=>held.current.clear()}
    >
      <button
        type="button"
        disabled={!canEnterNft()}
        onClick={enterNft}
        className="block w-full rounded-xl border border-cyan-300 bg-cyan-300 px-4 py-3 font-bold text-slate-950 disabled:opacity-40"
      >
        Enter NFT Studio
      </button>

      {!canEnterNft()&&(
        <p className="text-xs text-cyan-200">
          Approach the west-facing gallery entrance.
        </p>
      )}

      <button
        type="button"
        className={btn}
        onClick={()=>arrive.current('nft')}
      >
        Go to entrance
      </button>
    </div>
    :activeHud==='stadium'?<div
      className="mt-3 space-y-3"
      onFocusCapture={()=>held.current.clear()}
      onPointerDownCapture={()=>held.current.clear()}
    >
      <p className="text-sm text-slate-200">
        Explore the stadium and public spectator areas.
      </p>

      <button
        type="button"
        disabled={!canEnterStadium()}
        onClick={enterStadium}
        className="block w-full rounded-xl border border-cyan-300 bg-cyan-300 px-4 py-3 font-bold text-slate-950 disabled:opacity-40"
      >
        Enter stadium
      </button>

      {!canEnterStadium()&&(
        <p className="text-xs text-cyan-200">
          Approach the south-facing stadium entrance.
        </p>
      )}

      <button
        type="button"
        className={btn}
        onClick={()=>arrive.current('stadium')}
      >
        Go to entrance
      </button>

      <p className="text-xs text-slate-300">
        Public venue preview. Live events retain
        their existing admission requirements.
      </p>
    </div>
    :activeHud==='recording'?<div
      className="mt-3 space-y-2"
      onFocusCapture={()=>held.current.clear()}
      onPointerDownCapture={()=>held.current.clear()}
    >
      <button
        type="button"
        disabled={!canEnterRecording()}
        onClick={enterRecording}
        className="block w-full rounded-xl border border-cyan-300 bg-cyan-300 px-4 py-3 font-bold text-slate-950 disabled:opacity-40"
      >
        Enter Recording Studio
      </button>
      {!canEnterRecording()&&(
        <p className="text-xs text-cyan-200">
          Approach the studio entrance.
        </p>
      )}
      <button
        className={btn}
        onClick={()=>arrive.current('recording')}
      >
        Walk to entrance
      </button>
    </div>
    :SERVICE_ENTRANCES[activeHud!]?<div className="mt-3 space-y-2"><a className="block rounded-xl border border-cyan-200 bg-cyan-300 px-4 py-3 text-center font-bold text-slate-950 hover:bg-white" href={SERVICE_ENTRANCES[activeHud!].href} target={activeHud==='veritas'?'_blank':undefined} rel={activeHud==='veritas'?'noopener noreferrer':undefined}>Enter building · {SERVICE_ENTRANCES[activeHud!].action} →</a><button className={btn} onClick={()=>arrive.current(activeHud!)}>Walk to entrance</button><p className="text-xs text-slate-300">Opens the existing service or showroom; its own access rules still apply.</p></div>:<button className={btn+' mt-3'} onClick={()=>arrive.current(activeHud!)}>Go to building</button>}
    {canEdit&&activeHud!=='helicopter'&&baseAsset(activeHud!)&&<a className="mt-2 block rounded-lg border border-amber-300 px-3 py-2 text-center text-sm font-bold text-amber-200 hover:bg-amber-300/15" href={'/green-terrain?world=troo-verse&building='+encodeURIComponent(activeHud!)}>Move this building</a>}
   </aside>}

    {running&&interiorOpen&&(
      <div
        className="absolute inset-0 z-[60] bg-slate-950"
        aria-label={interiorBuilding==='smart-trust'
          ?'Smart Trust building interior'
          :interiorBuilding==='nft'
            ?'NFT Studio building interior'
            :interiorBuilding==='recording'
              ?'Recording Studio building interior'
              :interiorBuilding==='stadium'
              ?'Stadium building interior'
              :interiorBuilding==='airport'
                ?'Airport passenger terminal interior'
                :'TROO ID building interior'}
      >
        {interiorBuilding==='smart-trust'?(
          <VerseSmartTrustInterior
            onExit={exitTrooId}
            exitNotice={interiorExitNotice}
            avatarId={avatarId}
            cameraMode={mode==='third'?'third':'first'}
          />
        ):interiorBuilding==='nft'?(
          <VerseNftInterior
            onExit={exitTrooId}
            exitNotice={interiorExitNotice}
            avatarId={avatarId}
            cameraMode={mode==='third'?'third':'first'}
          />
        ):interiorBuilding==='recording'?(
          <VerseRecordingInterior
            onExit={exitTrooId}
            exitNotice={interiorExitNotice}
            avatarId={avatarId}
            cameraMode={mode==='third'?'third':'first'}
          />
        ):interiorBuilding==='stadium'?(
          <VerseStadiumInterior
            onExit={exitTrooId}
            exitNotice={interiorExitNotice}
            avatarId={avatarId}
            cameraMode={mode==='third'?'third':'first'}
          />
        ):interiorBuilding==='airport'?(
          <VerseAirportInterior
            onExit={exitTrooId}
            exitNotice={interiorExitNotice}
            avatarId={avatarId}
            cameraMode={mode==='third'?'third':'first'}
          />
        ):interiorBuilding==='sovereign'?(
        <VerseTrooIdInterior
          approved={canDrive}
          onExit={exitTrooId}
          exitNotice={interiorExitNotice}
          avatarId={avatarId}
          cameraMode={mode==='third'?'third':'first'}
        />
        ):null}
      </div>
    )}

  </div>
  {!autoEnter&&!running&&<section className="grid items-start gap-5 rounded-2xl border border-cyan-800/40 bg-[#101d29] p-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(230px,1fr)]">
   <div><h2 className="mb-2 text-lg font-semibold">Saved city layout · revision {layout.revision}</h2><VerseLayoutMap layout={layout} garage={garageMap} names={names} position={view} heading={view.heading} route={gps?.points} selected={selected} onSelect={chooseBuilding}/><p className="mt-2 text-xs text-slate-300">Gold marker: visitor, vehicle or helicopter position. H marks the helipad; A marks the airliner; P marks airport drop-offs. Active GPS routes appear in cyan.</p></div>
   {directory}
  </section>}

 </div>;
}
