import { clamp } from "@/util/math";
export class GameOptSanitizer {
    static sanitize(gameOpts: any, rules: any): void {
        const mpDialogSettings = rules.mpDialogSettings;
        const maxMoney = Math.max(mpDialogSettings.maxMoney || 10000, 50000);
        const minMoney = mpDialogSettings.minMoney || 5000;
        gameOpts.credits = Math.floor(clamp(gameOpts.credits, minMoney, maxMoney));
        gameOpts.gameSpeed = Math.floor(clamp(gameOpts.gameSpeed, 0, 6));
        gameOpts.buildSpeed = Math.round(clamp(Number(gameOpts.buildSpeed ?? 1) || 1, 1, 20));
        gameOpts.unitCount = Math.floor(clamp(gameOpts.unitCount, mpDialogSettings.minUnitCount ?? 0, mpDialogSettings.maxUnitCount ?? 10));
    }
}
