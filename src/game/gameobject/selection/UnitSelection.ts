import { SelectionModel } from './SelectionModel';
import { fnv32a } from '@/util/math';
import { GameObject } from '../GameObject';
export class UnitSelection {
    private selectedUnits: Set<GameObject>;
    private selectionModelsByUnit: Map<GameObject, SelectionModel>;
    private groups: Map<number, Set<GameObject>>;
    private hashNeedsUpdate: boolean;
    private hash: number;
    constructor() {
        this.selectedUnits = new Set();
        this.selectionModelsByUnit = new Map();
        this.groups = new Map();
        this.hashNeedsUpdate = true;
    }
    getOrCreateSelectionModel(unit: GameObject): SelectionModel {
        let model = this.selectionModelsByUnit.get(unit);
        if (!model) {
            model = new SelectionModel(unit);
            this.selectionModelsByUnit.set(unit, model);
        }
        return model;
    }
    deselectAll(): void {
        this.selectedUnits.forEach(unit => this.selectionModelsByUnit.get(unit)?.setSelected(false));
        this.selectedUnits.clear();
        this.hashNeedsUpdate = true;
    }
    addToSelection(unit: GameObject): void {
        this.selectedUnits.add(unit);
        this.getOrCreateSelectionModel(unit).setSelected(true);
        this.hashNeedsUpdate = true;
    }
    removeFromSelection(units: GameObject[]): void {
        units.forEach(unit => {
            this.selectedUnits.delete(unit);
            this.getOrCreateSelectionModel(unit).setSelected(false);
        });
        this.hashNeedsUpdate = true;
    }
    getSelectedUnits(): GameObject[] {
        return [...this.selectedUnits].filter(unit => !unit.isDestroyed && !unit.isCrashing && !unit.isDisposed && unit.isSpawned);
    }
    isSelected(unit: GameObject): boolean {
        return this.selectedUnits.has(unit);
    }
    cleanupUnit(unit: GameObject): void {
        this.selectionModelsByUnit.delete(unit);
        this.selectedUnits.delete(unit);
        this.removeUnitsFromGroup([unit]);
        this.hashNeedsUpdate = true;
    }
    updateHash(): void {
        this.hash = fnv32a([...this.selectedUnits].map(unit => unit.id));
    }
    getHash(): number {
        if (this.hashNeedsUpdate) {
            this.updateHash();
            this.hashNeedsUpdate = false;
        }
        return this.hash;
    }
    private isAliveUnit(unit: GameObject): boolean {
        return Boolean(unit && !unit.isDestroyed && !unit.isCrashing && !unit.isDisposed);
    }
    private isValidUnit(unit: GameObject): boolean {
        return this.isAliveUnit(unit) && Boolean(unit.isSpawned) && !(unit as any).limboData;
    }
    private pruneGroup(groupNumber: number): Set<GameObject> | undefined {
        const group = this.groups.get(groupNumber);
        if (!group) {
            return undefined;
        }
        for (const unit of [...group.values()]) {
            if (!this.isAliveUnit(unit)) {
                group.delete(unit);
                this.selectionModelsByUnit.get(unit)?.setControlGroupNumber(undefined);
            }
        }
        if (!group.size) {
            this.groups.delete(groupNumber);
            return undefined;
        }
        return group;
    }
    createGroup(groupNumber: number): void {
        this.addUnitsToGroup(groupNumber, this.getSelectedUnits());
    }
    addUnitsToGroup(groupNumber: number, units: GameObject[], clearExisting: boolean = true): void {
        const validUnits = units.filter(unit => this.isValidUnit(unit));
        this.removeUnitsFromGroup(validUnits);
        let group = this.groups.get(groupNumber);
        if (!group) {
            group = new Set();
            this.groups.set(groupNumber, group);
        }
        if (clearExisting) {
            [...group.values()].forEach(unit => this.selectionModelsByUnit.get(unit)?.setControlGroupNumber(undefined));
            group.clear();
        }
        for (const unit of validUnits) {
            group.add(unit);
            this.getOrCreateSelectionModel(unit).setControlGroupNumber(groupNumber);
        }
        if (!group.size) {
            this.groups.delete(groupNumber);
        }
    }
    clearGroup(groupNumber: number): GameObject[] {
        const group = this.groups.get(groupNumber);
        if (!group) {
            return [];
        }
        const removed = [...group.values()];
        for (const unit of removed) {
            this.selectionModelsByUnit.get(unit)?.setControlGroupNumber(undefined);
        }
        group.clear();
        this.groups.delete(groupNumber);
        return removed;
    }
    getUnitControlGroup(unit: GameObject): number | undefined {
        return this.selectionModelsByUnit.get(unit)?.getControlGroupNumber();
    }
    addGroupToSelection(groupNumber: number): GameObject[] {
        const units = this.getGroupUnits(groupNumber);
        for (const unit of units) {
            this.addToSelection(unit);
        }
        return units;
    }
    selectGroup(groupNumber: number): boolean {
        const units = this.getGroupUnits(groupNumber);
        if (!units.length) {
            return false;
        }
        this.deselectAll();
        for (const unit of units) {
            this.addToSelection(unit);
        }
        return true;
    }
    getGroupUnits(groupNumber: number): GameObject[] {
        const group = this.pruneGroup(groupNumber);
        if (!group) {
            return [];
        }
        return [...group.values()].filter(unit => this.isValidUnit(unit));
    }
    removeUnitsFromGroup(units: GameObject[]): GameObject[] {
        const removed: GameObject[] = [];
        const removedSet = new Set<GameObject>();
        for (const [groupNumber, group] of [...this.groups.entries()]) {
            for (const unit of units) {
                if (group.delete(unit) && !removedSet.has(unit)) {
                    removedSet.add(unit);
                    removed.push(unit);
                }
                this.selectionModelsByUnit.get(unit)?.setControlGroupNumber(undefined);
            }
            if (!group.size) {
                this.groups.delete(groupNumber);
            }
        }
        return removed;
    }
}
