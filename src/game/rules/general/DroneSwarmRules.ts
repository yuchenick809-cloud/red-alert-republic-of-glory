import { MissileRules } from './MissileRules';

export class DroneSwarmRules extends MissileRules {
    public pauseFrames: number = 1;
    public tiltFrames: number = 4;
    public pitchInitial: number = 0.26;
    public pitchFinal: number = 0.38;
    public turnRate: number = 0.14;
    public acceleration: number = 1.6;
    public altitude: number = 460;
    public damage: number = 62;
    public eliteDamage: number = 88;
    public bodyLength: number = 64;
    public lazyCurve: boolean = false;
    public swarmSpread: number = 0.28;
    public type: string = 'FPVDRONE';

    readIni(ini: any): DroneSwarmRules {
        this.pauseFrames = ini.getNumber("DroneSwarmPauseFrames", 1);
        this.tiltFrames = Math.max(1, ini.getNumber("DroneSwarmTiltFrames", 4));
        this.pitchInitial = ini.getNumber("DroneSwarmPitchInitial", 0.26);
        this.pitchFinal = ini.getNumber("DroneSwarmPitchFinal", 0.38);
        this.turnRate = ini.getNumber("DroneSwarmTurnRate", 0.14);
        this.acceleration = ini.getNumber("DroneSwarmAcceleration", 1.6);
        this.altitude = ini.getNumber("DroneSwarmAltitude", 460);
        this.damage = ini.getNumber("DroneSwarmDamage", 62);
        this.eliteDamage = ini.getNumber("DroneSwarmEliteDamage", 88);
        this.bodyLength = ini.getNumber("DroneSwarmBodyLength", 64);
        this.lazyCurve = ini.getBool("DroneSwarmLazyCurve", false);
        this.swarmSpread = ini.getNumber("DroneSwarmSpread", 0.28);
        this.type = ini.getString("DroneSwarmType") || "FPVDRONE";
        return this;
    }
}
