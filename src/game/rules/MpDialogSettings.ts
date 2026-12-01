import type { IniSection } from '../../data/IniSection';
export class MpDialogSettings {
    public minMoney!: number;
    public money!: number;
    public maxMoney!: number;
    public moneyIncrement!: number;
    public minUnitCount!: number;
    public unitCount!: number;
    public maxUnitCount!: number;
    public crates!: boolean;
    public gameSpeed!: number;
    public mcvRedeploys!: boolean;
    public shortGame!: boolean;
    public superWeapons!: boolean;
    public techLevel!: number;
    public alliesAllowed!: boolean;
    public allyChangeAllowed!: boolean;
    public mustAlly!: boolean;
    public bridgeDestruction!: boolean;
    public multiEngineer!: boolean;
    readIni(section: IniSection): this {
        if (section.has("MinMoney"))
            this.minMoney = section.getNumber("MinMoney");
        if (section.has("Money"))
            this.money = section.getNumber("Money");
        if (section.has("MaxMoney"))
            this.maxMoney = Math.max(section.getNumber("MaxMoney"), 50000);
        if (section.has("MoneyIncrement"))
            this.moneyIncrement = section.getNumber("MoneyIncrement");
        if (section.has("MinUnitCount"))
            this.minUnitCount = section.getNumber("MinUnitCount");
        if (section.has("UnitCount"))
            this.unitCount = section.getNumber("UnitCount");
        if (section.has("MaxUnitCount"))
            this.maxUnitCount = section.getNumber("MaxUnitCount");
        if (section.has("Crates"))
            this.crates = section.getBool("Crates");
        if (section.has("GameSpeed"))
            this.gameSpeed = section.getNumber("GameSpeed");
        if (section.has("MCVRedeploys"))
            this.mcvRedeploys = section.getBool("MCVRedeploys");
        if (section.has("ShortGame"))
            this.shortGame = section.getBool("ShortGame");
        if (section.has("SuperWeapons"))
            this.superWeapons = section.getBool("SuperWeapons");
        if (section.has("TechLevel"))
            this.techLevel = section.getNumber("TechLevel");
        if (section.has("AlliesAllowed"))
            this.alliesAllowed = section.getBool("AlliesAllowed", true);
        if (section.has("AllyChangeAllowed"))
            this.allyChangeAllowed = section.getBool("AllyChangeAllowed", true);
        if (section.has("MustAlly"))
            this.mustAlly = section.getBool("MustAlly");
        if (section.has("BridgeDestruction"))
            this.bridgeDestruction = section.getBool("BridgeDestruction", true);
        if (section.has("MultiEngineer"))
            this.multiEngineer = section.getBool("MultiEngineer");
        return this;
    }
}
