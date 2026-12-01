import { IniFile } from '@/data/IniFile';
import { Palette } from '@/data/Palette';
import { MemArchive } from '@/data/vfs/MemArchive';
import { VirtualFileSystem } from '@/data/vfs/VirtualFileSystem';
import { LazyResourceCollection } from '@/engine/LazyResourceCollection';
import { Strings } from '@/data/Strings';
import { generateAllCustomUnitAssets } from './CustomUnitModels';

const ARCHIVE_NAME = 'custom_units_rog_v2.archive';

const CUSTOM_RULES_INI = `
[General]
PadAircraft=ORCA,ORCA2,BEAG,ORCAK,J35
DroneSwarmPauseFrames=1
DroneSwarmTiltFrames=4
DroneSwarmPitchInitial=0.26
DroneSwarmPitchFinal=0.38
DroneSwarmTurnRate=0.14
DroneSwarmAcceleration=1.6
DroneSwarmAltitude=460
DroneSwarmDamage=62
DroneSwarmEliteDamage=88
DroneSwarmBodyLength=64
DroneSwarmLazyCurve=no
DroneSwarmSpread=0.28
DroneSwarmType=FPVDRONE

[CombatDamage]
DroneSwarmWarhead=DroneSwarmWH
DroneSwarmEliteWarhead=DroneSwarmEWH

[AircraftTypes]
0=J35
1=FPVDRONE

[VehicleTypes]
0=DRONESWRM

[Warheads]
0=J35APWH
1=DroneSwarmWH
2=DroneSwarmEWH

; Retire legacy placeholder China fighter and prevent Allied Intruder from leaking onto China Airforce HQ
[J10]
TechLevel=-1

[ORCA]
ForbiddenHouses=Alliance,Confederation

[ORCA2]
ForbiddenHouses=Alliance,Confederation

; === 中国专属第五代隐身多用途舰载/陆基战斗机：歼-35隐身战机 ===
[J35]
UIName=Name:J35
Name=Shenyang J-35 Stealth Fighter
Image=J35
Prerequisite=RADAR
Primary=J35Missile
ElitePrimary=J35MissileE
CanPassiveAquire=no
CanRetaliate=no
Strength=260
Category=AirPower
Armor=light
TechLevel=3
Sight=9
RadarInvisible=yes
Landable=yes
MoveToShroud=yes
Dock=CARADR,GAAIRC,AMRADR
PipScale=Ammo
Speed=17
PitchSpeed=1.1
PitchAngle=0
OmniFire=yes
Owner=British,French,Germans,Americans,Alliance,Russians,Confederation,Africans,Arabs
RequiredHouses=Confederation
Cost=1450
Points=35
ROT=4
Ammo=2
Crewed=yes
ConsideredAircraft=yes
AirportBound=yes
AllowedToStartInMultiplayer=no
CrateGoodie=no
GuardRange=30
IsSelectableCombatant=yes
Explosion=TWLT070,S_BANG48,S_BRNL58,S_CLSN58,S_TUMU60
MaxDebris=3
VoiceSelect=BlackEagleSelect
VoiceMove=BlackEagleMove
VoiceAttack=BlackEagleAttackCommand
VoiceCrashing=BlackEagleVoiceDie
MoveSound=BlackEagleMoveLoop
CrashingSound=BlackEagleDie
ImpactLandSound=GenAircraftCrash
Locomotor={4A582746-9839-11d1-B709-00A024DDAFD1}
MovementZone=Fly
ThreatPosed=30
DamageParticleSystems=SparkSys,SmallGreySSys
VeteranAbilities=STRONGER,FIREPOWER,SIGHT,FASTER
EliteAbilities=SELF_HEAL,STRONGER,FIREPOWER,ROF

[J35Missile]
Damage=120
ROF=12
Range=7
Projectile=AirToGroundMissile
Speed=80
Warhead=J35APWH
Report=BlackEagleAttack

[J35MissileE]
Damage=155
ROF=10
Range=8
Projectile=AirToGroundMissile
Speed=85
Warhead=J35APWH
Report=BlackEagleAttack

[J35APWH]
Wall=yes
Wood=yes
CellSpread=0.65
PercentAtMax=.6
Verses=100%,100%,95%,100%,100%,95%,90%,100%,80%,100%,100%
Conventional=yes
Rocker=yes
Bright=yes
InfDeath=3
AnimList=S_CLSN30,S_CLSN42,EXPLOMED
ProneDamage=75%

; === 全阵营通用高机动蜂群巡飞弹发射车：无人机打击群 ===
[DRONESWRM]
UIName=Name:DRONESWRM
Name=Explosive Drone Swarm Launcher
Image=DRSWRM
Category=Support
Prerequisite=FACTORY,RADAR
Primary=DroneSwarmLauncher
CanPassiveAquire=yes
CanRetaliate=yes
Spawns=FPVDRONE
SpawnsNumber=5
SpawnRegenRate=220
SpawnReloadRate=0
NoSpawnAlt=yes
Strength=230
Armor=light
TechLevel=5
Turret=no
Sight=9
Speed=7
SpeedType=Wheel
Owner=British,French,Germans,Americans,Alliance,Russians,Confederation,Africans,Arabs
Cost=1350
Points=45
ROT=6
AllowedToStartInMultiplayer=no
CrateGoodie=yes
Crusher=no
Crewed=yes
IsSelectableCombatant=yes
Explosion=TWLT070,S_BANG48,S_BRNL58,S_CLSN58,S_TUMU60
VoiceSelect=GenSovVehicleSelect
VoiceMove=GenSovVehicleMove
VoiceAttack=GenSovVehicleAttackCommand
DieSound=GenVehicleDie
MoveSound=V3MoveStart
MaxDebris=3
Locomotor={4A582741-9839-11d1-B709-00A024DDAFD1}
MovementZone=Normal
ThreatPosed=30
DamageParticleSystems=SparkSys,SmallGreySSys
Weight=2.8
Trainable=yes
VeteranAbilities=STRONGER,FIREPOWER,ROF,SIGHT,FASTER
EliteAbilities=SELF_HEAL,STRONGER,FIREPOWER,ROF

[DroneSwarmLauncher]
Damage=1
ROF=85
Range=13.5
MinimumRange=3.5
Spawner=yes
Projectile=InvisibleHigh
Speed=7
Warhead=Special
OmniFire=yes
Report=HornetAttack

; === 单体携行高爆破片战斗部的自杀式巡飞无人机 ===
[FPVDRONE]
UIName=Name:FPVDRONE
Name=Explosive Loitering Drone
Image=FPVDRN
FireAngle=1
Strength=36
Category=AirPower
Armor=special_2
Spawned=yes
MissileSpawn=yes
TechLevel=-1
Sight=2
RadarInvisible=no
Landable=yes
MoveToShroud=yes
Ammo=1
Speed=22
Owner=British,French,Germans,Americans,Alliance,Russians,Confederation,Africans,Arabs
Cost=50
Points=5
ROT=8
Crewed=no
Explodes=no
Trainable=no
AllowedToStartInMultiplayer=no
CrateGoodie=no
GuardRange=30
Explosion=TWLT070,S_BANG48,S_BRNL58
MaxDebris=1
Locomotor={B7B49766-E576-11d3-9BD9-00104B972FE8}
MovementZone=Fly
ThreatPosed=10
DamageParticleSystems=SmallGreySSys
AuxSound1=HornetAttack

[DroneSwarmWH]
CellSpread=1.65
PercentAtMax=.45
Wall=yes
Wood=yes
Verses=100%,95%,85%,80%,75%,70%,85%,90%,55%,90%,100%
Conventional=yes
Rocker=yes
InfDeath=2
AnimList=XGRYSML1,EXPLOSML,EXPLOMED,TWLT070
Deform=6%
DeformThreshhold=150
Tiberium=yes
Sparky=no
Bright=yes
ProneDamage=85%

[DroneSwarmEWH]
CellSpread=2.2
PercentAtMax=.55
Wall=yes
Wood=yes
Verses=100%,100%,90%,85%,80%,75%,90%,95%,65%,95%,100%
Conventional=yes
Rocker=yes
InfDeath=2
AnimList=EXPLOMED,EXPLOLRG,TWLT070
Deform=10%
DeformThreshhold=120
Tiberium=yes
Sparky=no
Bright=yes
ProneDamage=90%
`;

const CUSTOM_ART_INI = `
[J35]
Cameo=J35ICON
AltCameo=J35ICON
Voxel=yes
Remapable=yes
PrimaryFireFLH=20,24,-10

[DRSWRM]
Cameo=DRSWICON
AltCameo=DRSWICON
Voxel=yes
Remapable=yes
PrimaryFireFLH=24,28,98

[FPVDRN]
SpawnDelay=2
Voxel=yes
Remapable=yes
CanBeHidden=no
`;

export class CustomUnitsPack {
    public static readonly HASH_SIGNATURE = `ROG_CUSTOM_UNITS_V2:${CUSTOM_RULES_INI.length}:${CUSTOM_ART_INI.length}`;
    private static cachedArchive?: MemArchive;
    private static cachedPaletteHash?: number;

    public static ensureRegistered(
        vfs?: VirtualFileSystem,
        palettes?: LazyResourceCollection<Palette>,
        images?: LazyResourceCollection<any>,
        voxels?: LazyResourceCollection<any>,
        voxelAnims?: LazyResourceCollection<any>
    ): void {
        if (!vfs) {
            return;
        }
        let cameoPal: Palette | undefined;
        try {
            cameoPal = palettes?.get('cameo.pal');
        }
        catch {
            cameoPal = undefined;
        }
        const palHash = cameoPal?.hash ?? 0;

        if (!this.cachedArchive || this.cachedPaletteHash !== palHash) {
            const archive = new MemArchive();
            const assets = generateAllCustomUnitAssets(cameoPal);
            for (const vf of [...assets.voxels, ...assets.hvas, ...assets.cameos]) {
                archive.addFile(vf);
            }
            this.cachedArchive = archive;
            this.cachedPaletteHash = palHash;

            // Clear any stale cached entries in resource collections if regenerated
            for (const key of ['j35icon.shp', 'drswicon.shp', 'J35ICON.SHP', 'DRSWICON.SHP']) {
                images?.clear(key);
            }
            for (const key of ['j35.vxl', 'drswrm.vxl', 'drswrmwo.vxl', 'fpvdrn.vxl']) {
                voxels?.clear(key);
            }
            for (const key of ['j35.hva', 'drswrm.hva', 'drswrmwo.hva', 'fpvdrn.hva']) {
                voxelAnims?.clear(key);
            }
        }

        if (!vfs.hasArchive(ARCHIVE_NAME) || this.cachedPaletteHash === palHash) {
            vfs.prependArchive(this.cachedArchive, ARCHIVE_NAME);
        }
    }

    public static getRulesIni(): IniFile {
        return new IniFile(CUSTOM_RULES_INI);
    }

    public static getArtIni(): IniFile {
        return new IniFile(CUSTOM_ART_INI);
    }

    public static registerStrings(strings: Strings): void {
        strings.setValue('Name:J35', '歼-35隐身战机');
        strings.setValue('Name:DRONESWRM', '无人机打击群');
        strings.setValue('Name:FPVDRONE', '巡飞爆破无人机');
    }
}
