import { Palette } from '@/data/Palette';
import { VirtualFile } from '@/data/vfs/VirtualFile';
import { CameoPainter, createSingleSectionHvaVirtualFile, VoxelGrid } from './VxlEncoder';

export interface GeneratedCustomAssets {
    voxels: VirtualFile[];
    hvas: VirtualFile[];
    cameos: VirtualFile[];
}

/**
 * Generates Shenyang J-35 Stealth Fighter (`j35.vxl` + `j35.hva`).
 * Grid: 76 (length, +X nose) x 56 (wingspan, Y) x 20 (height, +Z up).
 */
export function buildJ35Model(): { vxl: VirtualFile; hva: VirtualFile } {
    const g = new VoxelGrid(76, 56, 20);
    const cy = g.centerY; // 27.5

    // 1. Blended stealth fuselage + nose radome + twin engine nacelles
    for (let x = 3; x <= 74; x++) {
        let halfWidth: number;
        let zBot: number;
        let zTop: number;

        if (x >= 56) {
            // Sharp diamond-chined stealth nose & radome (x = 56..74)
            const u = (74 - x) / 18; // 0 at tip -> 1 at x=56
            halfWidth = 0.6 + Math.pow(u, 0.82) * 5.6;
            zBot = 7.2 - u * 2.4;
            zTop = 8.4 + Math.pow(u, 0.85) * 3.2;
        }
        else if (x >= 40) {
            // Forward fuselage + cockpit + DSI supersonic inlets (x = 40..55)
            const u = (x - 40) / 16; // 0 at mid-root -> 1 at nose-join
            halfWidth = 8.8 - u * 2.4;
            zBot = 4.6 + u * 0.2;
            zTop = 11.6;
        }
        else if (x >= 14) {
            // Wide blended lifting body + internal weapon bay + twin engine spine (x = 14..39)
            halfWidth = 9.0;
            zBot = 4.5;
            zTop = 11.5;
        }
        else {
            // Twin tailbooms & serrated exhaust shroud (x = 3..13)
            const u = (x - 3) / 11;
            halfWidth = 6.8 + u * 2.0;
            zBot = 5.4 - u * 0.9;
            zTop = 10.6 + u * 0.8;
        }

        for (let y = 0; y < g.sizeY; y++) {
            const absDy = Math.abs(y - cy);
            if (absDy > halfWidth) {
                continue;
            }
            const latFrac = absDy / Math.max(0.5, halfWidth);
            // Sharp stealth chine cross-section (diamond-hexagonal edge)
            const chinePinch = Math.pow(latFrac, 1.55);
            const colZBot = Math.round(zBot + chinePinch * 2.3);
            // Twin engine nacelles subtle valley on rear centerline
            const twinEngineDip = x >= 6 && x <= 34 && absDy < 2.0 ? 0.7 : 0;
            const twinEngineHump = x >= 6 && x <= 38 && absDy >= 2.5 && absDy <= 5.5 ? 0.6 : 0;
            const colZTop = Math.round(zTop - chinePinch * 2.5 - twinEngineDip + twinEngineHump);

            for (let z = colZBot; z <= colZTop; z++) {
                let color = 53; // Deep J-35 dark gunmetal stealth RAM coating (calibrated for RA2 Phong lighting)
                if (x >= 67) {
                    // Dark radar-absorbent nose radome cone + pitot tip
                    color = x >= 73 ? 45 : (z >= 8 ? 57 : 59);
                }
                else if (latFrac > 0.84) {
                    // Pale RAM radar-scattering chine edge highlight (signature J-35 sawtooth trim)
                    color = 46;
                }
                else if (z >= colZTop) {
                    // Sunlit dorsal stealth coating with subtle dark slate/gunmetal RAM panel modulation
                    color = ((x >> 2) + (Math.round(absDy) >> 1)) % 3 === 0 ? 52 : 93;
                }
                else if (z <= colZBot) {
                    // Ventral belly + internal weapon bay door seam lines
                    if (x >= 22 && x <= 38 && (Math.abs(absDy - 1.0) < 0.7 || Math.abs(absDy - 4.8) < 0.6)) {
                        color = 60;
                    }
                    else {
                        color = 56;
                    }
                }
                else {
                    color = 54;
                }
                g.set(x, y, z, color);
            }
        }
    }

    // 2. Ventral EOTS (Electro-Optical Targeting System) faceted sapphire sensor under chin
    g.fillSymBox(56, 60, 0, 1.2, 4, 5, (x, _dy, z) => (x >= 59 && z === 4 ? 193 : 195));

    // 3. DSI (Diverterless Supersonic Inlet) compression bumps & dark intake tunnels
    for (let x = 44; x <= 51; x++) {
        for (let y = 0; y < g.sizeY; y++) {
            const absDy = Math.abs(y - cy);
            if (absDy >= 5.5 && absDy <= 8.5) {
                if (x >= 49) {
                    // Recessed dark intake mouth
                    g.set(x, y, 7, 62);
                    g.set(x, y, 8, 60);
                }
                else {
                    // Sculpted DSI compression bump
                    g.set(x, y, 9, 51);
                }
            }
        }
    }

    // 4. Gold/Amber ITO Stealth Bubble Canopy (x = 43..59, z = 11..15)
    for (let x = 43; x <= 59; x++) {
        const u = (x - 51) / 8.2; // -1..+1
        const canopyProfile = Math.max(0, 1 - u * u);
        const maxH = 11.2 + canopyProfile * 3.9;
        const maxW = 0.8 + Math.sqrt(canopyProfile) * 2.7;
        for (let y = 0; y < g.sizeY; y++) {
            const absDy = Math.abs(y - cy);
            if (absDy > maxW) {
                continue;
            }
            const latH = Math.sqrt(Math.max(0, 1 - (absDy / maxW) * (absDy / maxW)));
            const zTop = Math.round(11 + (maxH - 11) * latH);
            for (let z = 11; z <= zTop; z++) {
                let c = 189; // Rich deep amber-gold ITO stealth glass
                if (x >= 52 && x <= 56 && z >= zTop && absDy <= 1.2) {
                    c = 187; // Warm gold sun glint
                }
                else if (x === 49 && absDy <= 1.5 && z === zTop) {
                    c = 194; // Deep sapphire HUD reflection
                }
                else if (x <= 45) {
                    c = 52; // Aft turtleback fairing
                }
                g.set(x, y, z, c);
            }
        }
    }

    // 5. Swept Trapezoidal Stealth Main Wings (x = 17..43, absDy = 8.5..26.5)
    for (let y = 0; y < g.sizeY; y++) {
        const absDy = Math.abs(y - cy);
        if (absDy < 8.5 || absDy > 26.5) {
            continue;
        }
        const spanT = (absDy - 8.5) / 18.0; // 0 at wing root -> 1 at wingtip
        // Aligned stealth leading-edge sweep (~38 deg) & forward-swept trailing edge
        const xLead = 43.5 - spanT * 15.5;
        const xTrail = 17.5 + spanT * 4.5;
        for (let x = Math.round(xTrail); x <= Math.round(xLead); x++) {
            const chord = Math.max(1, xLead - xTrail);
            const chordT = (x - xTrail) / chord; // 0 trailing -> 1 leading
            const zCenter = 8.2 - spanT * 0.4;
            const thick = spanT < 0.45 && chordT > 0.25 && chordT < 0.78 ? 0.65 : 0.25;
            const zLo = Math.round(zCenter - thick);
            const zHi = Math.round(zCenter + thick);

            for (let z = zLo; z <= zHi; z++) {
                let c = z >= zHi ? 53 : 56;
                // Stealth RAM pale leading & trailing edge tape
                if (x >= xLead - 1.1 || x <= xTrail + 0.9) {
                    c = 46;
                }
                // Player House-Color tactical wing chevron & roundel zone
                else if (spanT >= 0.32 && spanT <= 0.68 && Math.abs(chordT - 0.52) <= 0.14 && z >= zHi) {
                    c = spanT < 0.5 ? 23 : 26;
                }
                // PLA red-gold low-vis star accent near outer wing
                else if (Math.abs(spanT - 0.76) < 0.08 && Math.abs(chordT - 0.48) < 0.12 && z >= zHi) {
                    c = 201;
                }
                // Wingtip navigation lights
                if (absDy >= 25.6 && chordT > 0.4 && chordT < 0.75) {
                    c = y < cy ? 201 : 193;
                }
                g.set(x, y, z, c);
            }
        }
    }

    // 6. Clipped All-Moving Stealth Horizontal Tailplanes (x = 3..15, absDy = 7.5..19.5)
    for (let y = 0; y < g.sizeY; y++) {
        const absDy = Math.abs(y - cy);
        if (absDy < 7.5 || absDy > 19.5) {
            continue;
        }
        const spanT = (absDy - 7.5) / 12.0;
        const xLead = 15.5 - spanT * 8.0;
        const xTrail = 3.0 + spanT * 2.2;
        for (let x = Math.round(xTrail); x <= Math.round(xLead); x++) {
            const isEdge = x >= xLead - 0.9 || x <= xTrail + 0.8;
            g.set(x, y, 8, isEdge ? 46 : 54);
        }
    }

    // 7. Outward-Canted Twin Vertical Stabilizers (~26 deg outward cant, x = 6..21, z = 10..18)
    for (let z = 10; z <= 18; z++) {
        const hT = (z - 10) / 8.0; // 0 at base -> 1 at fin tip
        const cantDy = 5.4 + hT * 4.4; // Cants outward from dy=5.4 to dy=9.8
        const xLead = 21.0 - hT * 7.2;
        const xTrail = 6.2 + hT * 1.8;
        for (let x = Math.round(xTrail); x <= Math.round(xLead); x++) {
            let c = 52;
            if (x >= xLead - 1.0 || z === 18) {
                c = 45; // Stealth RAM fin leading/tip cap
            }
            else if (z >= 14 && z <= 16 && x >= xTrail + 1.5 && x <= xLead - 2.0) {
                c = 24; // Player House-Color tailfin flash stripe
            }
            g.setSymY(x, cantDy, z, c);
            if (hT < 0.65) {
                g.setSymY(x, cantDy - 0.7, z, 55);
            }
        }
    }

    // 8. Twin Serrated WS-19/WS-21 Stealth Exhaust Nozzles & Blue-Gold Afterburners (x = 0..5, dy = ±3.8)
    for (const sign of [-1, 1]) {
        const ny = cy + sign * 3.8;
        const nz = 7.8;
        for (let x = 0; x <= 5; x++) {
            const rOuter = x <= 1 ? 2.1 : 2.5;
            for (let z = 5; z <= 11; z++) {
                for (let y = Math.floor(ny - 3); y <= Math.ceil(ny + 3); y++) {
                    const r = Math.hypot(y - ny, z - nz);
                    if (r > rOuter) {
                        continue;
                    }
                    if (x === 0) {
                        // Glowing shock-diamond afterburner plume
                        g.set(x, y, z, r < 1.1 ? 32 : r < 1.8 ? 192 : 187);
                    }
                    else if (x <= 2 && r < 1.45) {
                        // Deep glowing turbine core
                        g.set(x, y, z, r < 0.8 ? 192 : 188);
                    }
                    else {
                        // Dark titanium serrated stealth nozzle petals
                        const petal = (x + y + z) % 2 === 0 ? 50 : 56;
                        g.set(x, y, z, petal);
                    }
                }
            }
        }
    }

    // 9. Compact Ventral Landing Gear Fairings so parked helipad stance sits naturally
    g.fillSymBox(53, 56, 0, 0.8, 2, 4, 52);
    g.setSymY(54, 0, 2, 60);
    g.fillSymBox(25, 29, 4.2, 5.4, 2, 4, 52);
    g.setSymY(27, 4.8, 2, 60);

    return {
        vxl: g.toVxlVirtualFile('j35.vxl', { scale: 0.86, zMinOffset: -1.72 }),
        hva: createSingleSectionHvaVirtualFile('j35.hva'),
    };
}

/**
 * Generates Unified Explosive Drone Swarm Carrier (`drswrm.vxl` armed / `drswrmwo.vxl` empty).
 * Inspired by CETC 48-Cell Modular Swarm Launcher on 6x6 Mengshi Armored Tactical Chassis.
 * Grid: 70 (length, +X cab front) x 38 (width, Y) x 30 (height, +Z up).
 */
export function buildDroneSwarmVehicleModel(armed: boolean): { vxl: VirtualFile; hva: VirtualFile } {
    const g = new VoxelGrid(70, 38, 30);
    const cy = g.centerY; // 18.5
    const baseName = armed ? 'drswrm' : 'drswrmwo';

    // 1. Heavy-Duty 6x6 Armored Chassis Frame & V-Hull Belly (x = 5..66, z = 4..8)
    g.fillSymBox(5, 66, 0, 10.5, 4, 7, (_x, absDy, z) => {
        if (z === 4 && absDy > 7.5) return -1; // V-hull blast bevel
        return z >= 7 ? 53 : 58;
    });

    // Side armored skirts & step rails between axles
    g.fillSymBox(33, 47, 11, 14.5, 5, 8, (_x, absDy, z) => (absDy > 13.5 && z === 8 ? 49 : 74));

    // 2. 6 Heavy Off-Road Tactical Tires (3 axles: x = 12, 25, 55; radius = 5, cz = 5 -> touches z = 0)
    for (const axleX of [12, 25, 55]) {
        // Carve wheel well clearance first
        g.fillSymBox(axleX - 6, axleX + 6, 11.2, 17.5, 0, 11, 0);
        // Sculpt beveled armored fender flare above wheel
        g.fillSymBox(axleX - 6, axleX + 6, 11.5, 16.5, 11, 12, (_x, absDy) => (absDy >= 15.5 ? 52 : 73));
        // Add 3D cylindrical off-road wheel with tread lugs + armored hub
        g.addSymWheelPair(axleX, 5, 5.0, 12.0, 16.5, 61, 58, 51, 45);
    }

    // 3. Armored Mengshi-Style Sloped Tactical Cab (x = 43..68, z = 7..20)
    for (let x = 43; x <= 68; x++) {
        let zTop: number;
        let halfW: number;
        if (x >= 58) {
            // Sloped armored engine hood & front bullbar grille (x = 58..68)
            const u = (x - 58) / 10; // 0 at windshield base -> 1 at bumper
            zTop = 14.8 - u * 2.8;
            halfW = 15.0 - u * 1.6;
        }
        else if (x >= 52) {
            // Sloped ballistic V-windshield section (x = 52..57)
            const u = (58 - x) / 6; // 0 at hood -> 1 at cab roof
            zTop = 14.8 + u * 5.2;
            halfW = 15.2 - u * 0.6;
        }
        else {
            // Crew armored cabin roof (x = 43..51)
            zTop = 20.0;
            halfW = 15.2;
        }

        for (let y = 0; y < g.sizeY; y++) {
            const absDy = Math.abs(y - cy);
            if (absDy > halfW) {
                continue;
            }
            const topBevel = absDy > halfW - 1.5 ? 1 : 0;
            const colTop = Math.round(zTop) - topBevel;
            for (let z = 8; z <= colTop; z++) {
                let c = 73; // Authentic Westwood dark military olive-khaki armor

                // Front armored grille, bumper, xenon headlights & amber fog lamps
                if (x >= 67) {
                    if (z <= 9) {
                        c = 55; // Heavy steel bullbar bumper
                    }
                    else if (z >= 10 && z <= 11 && absDy >= 9.5 && absDy <= 12.8) {
                        c = z === 11 ? 38 : 187; // Dual LED/xenon headlights
                    }
                    else if (z === 9 && absDy >= 10.5 && absDy <= 12.5) {
                        c = 189; // Amber tactical fog lights
                    }
                    else if (absDy <= 7.5 && z >= 10 && z <= 12) {
                        c = Math.round(absDy) % 2 === 0 ? 59 : 51; // Armored radiator slats
                    }
                }
                // Hood louvers & dark slate center armor panel
                else if (x >= 59 && x <= 65 && z >= colTop && absDy >= 2.5 && absDy <= 8.5) {
                    c = x % 2 === 0 ? 53 : 74;
                }
                // Ballistic V-windshield with center armor divider & sky reflection
                else if (x >= 53 && x <= 57 && z >= 15 && absDy <= 12.5) {
                    if (absDy <= 1.0) {
                        c = 54; // Center armored windshield pillar
                    }
                    else {
                        c = x + Math.round(absDy) === 62 ? 193 : z >= 18 ? 93 : 60;
                    }
                }
                // Side ballistic crew windows (x = 46..52, z = 15..18)
                else if (x >= 46 && x <= 52 && z >= 15 && z <= 18 && absDy >= halfW - 1.3) {
                    c = z === 18 ? 92 : 60;
                }
                // Player House-Color armored crew door & tactical stripe
                else if (x >= 45 && x <= 55 && z >= 10 && z <= 14 && absDy >= halfW - 1.4) {
                    c = z >= 12 ? 23 : 26;
                }
                // Cab roof tactical house-color identification stripe + dark olive-slate roof
                else if (z >= colTop) {
                    c = absDy >= 9.5 && absDy <= 12.5 && x >= 45 && x <= 50 ? 24 : 72;
                }
                // Lower side armor shading
                else if (z <= 9) {
                    c = 76;
                }

                g.set(x, y, z, c);
            }
        }
    }

    // 4. Roof C4ISR Swarm Data-Link Phased Array & EO/IR Sensor Mast (x = 44..50, z = 20..27)
    g.fillSymBox(45, 49, 0, 2.5, 20, 23, 52); // Sensor mast pedestal
    g.fillEllipsoid(47, cy, 25, 2.4, 2.4, 2.2, (x, _y, z) => {
        if (x >= 49 && z === 25) return 193; // Forward EO optical seeker lens
        return z >= 26 ? 46 : 51;
    });
    // Twin whip antennas on rear of cab roof
    for (let z = 20; z <= 28; z++) {
        g.setSymY(44, 11.5, z, z === 28 ? 201 : 54);
    }

    // 5. Rear Stabilizer Outriggers & Hydraulic Elevation Cradle (x = 4..36, z = 8..15)
    g.fillSymBox(4, 8, 11.5, 15.5, 5, 10, (_x, _dy, z) => (z <= 6 ? 188 : 55)); // Rear hydraulic jacks + hazard stripes
    g.fillSymBox(16, 33, 3.5, 7.5, 8, 15, 54); // Heavy twin hydraulic elevation rams

    // 6. Elevated ~24-deg Modular 48-Cell Swarm Box Launcher Array (x = 4..41, absDy = 1.2..15.5)
    // Tilted upward toward +X so the multi-cell muzzle face peers cleanly above the cab!
    const podX0 = 5;
    const podX1 = 40;
    for (let x = podX0; x <= podX1; x++) {
        const u = (x - podX0) / (podX1 - podX0); // 0 rear -> 1 front muzzle face
        const zFloor = 9.0 + u * 9.6; // Rises from z=9 at rear to z=18.6 at front
        const zCeil = zFloor + 9.4;   // Rises from z=18.4 at rear to z=28.0 at front
        const isFrontMuzzle = x >= podX1 - 2;
        const isRearCap = x <= podX0 + 1;

        for (let y = 0; y < g.sizeY; y++) {
            const absDy = Math.abs(y - cy);
            // Twin modular launch canisters: dy = 1.5 .. 15.5 (with 3-voxel central gantry spine)
            if (absDy > 15.5) {
                continue;
            }
            if (absDy < 1.5) {
                // Central armored gantry beam between Left & Right 24-cell pods
                for (let z = Math.round(zFloor); z <= Math.round(zFloor + 5.5); z++) {
                    g.set(x, y, z, 55);
                }
                continue;
            }

            const zLo = Math.round(zFloor);
            const zHi = Math.min(g.sizeZ - 1, Math.round(zCeil));
            const isPodOuterWall = absDy <= 2.4 || absDy >= 14.5;

            for (let z = zLo; z <= zHi; z++) {
                const isPodFloorOrRoof = z === zLo || z === zHi;

                if (isFrontMuzzle && !isPodOuterWall && !isPodFloorOrRoof) {
                    // Multi-cell honeycomb matrix on front launch face (4 cols x 3 rows per side = 24x2 cells!)
                    const localY = Math.round(absDy - 2.5); // 0..11
                    const localZ = z - (zLo + 1);           // 0..7
                    const isCellDivider = localY % 3 === 0 || localZ % 3 === 0;

                    if (isCellDivider) {
                        g.set(x, y, z, 52); // Gunmetal launch tube divider grid
                    }
                    else if (armed) {
                        // ARMED STATE: Recessed tube rim at x=podX1 with bright red/gold explosive warhead nosecones inside!
                        if (x === podX1) {
                            g.set(x, y, z, 58); // Shallow recessed muzzle lip
                        }
                        else {
                            g.set(x, y, z, (localY + localZ) % 2 === 0 ? 201 : 188); // Crimson & gold warhead tips!
                        }
                    }
                    else {
                        // EMPTY / RELOADING STATE (`drswrmwo.vxl`): Deep dark smoked empty launch tubes!
                        if (x >= podX1 - 1) {
                            g.set(x, y, z, 0); // Carve actual 3D hollow recess into the empty tubes!
                        }
                        else {
                            g.set(x, y, z, 62); // Dark soot-black interior
                        }
                    }
                    continue;
                }

                // Pod exterior armor, structural ribs, status strobes & Player House-Color side/dorsal plates
                let c = 73; // Authentic dark military olive-khaki canister body
                if (isFrontMuzzle) {
                    // Front muzzle collar frame + armed/reload status LEDs on top corners
                    if (z === zHi && absDy >= 12.5) {
                        c = armed ? 193 : 189; // Cyan READY strobe vs Amber RELOADING strobe
                    }
                    else {
                        c = 50; // Gunmetal steel muzzle frame
                    }
                }
                else if (isRearCap) {
                    // Rear blast-vented exhaust doors
                    c = z % 2 === 0 ? 54 : 59;
                }
                else if (absDy >= 14.2 && z >= zLo + 2 && z <= zHi - 2 && x >= 10 && x <= 35) {
                    // Bold Player House-Color armored side panel with diagonal gunmetal chevron ribs
                    const stripe = (x + z) % 6 === 0;
                    c = stripe ? 53 : (z >= zHi - 3 ? 23 : 26);
                }
                else if (z >= zHi - 1) {
                    // High-detail dorsal canister grid: dark gunmetal cross-ribs + faction dorsal armor stripe
                    if (x % 5 === 0 || Math.abs(absDy - 2.5) < 0.8 || Math.abs(absDy - 14.5) < 0.8) {
                        c = 52; // Gunmetal modular reload hatch frame
                    }
                    else if (Math.abs(absDy - 8.5) < 1.6 && x >= 11 && x <= 34) {
                        c = armed ? 24 : 56; // Rich House-Color dorsal stripe when armed, dark slate when empty!
                    }
                    else {
                        c = 74;
                    }
                }
                else if (x % 6 === 0) {
                    c = 53; // Exterior gunmetal structural rib
                }

                g.set(x, y, z, c);
            }
        }
    }

    return {
        vxl: g.toVxlVirtualFile(`${baseName}.vxl`, { scale: 0.86, zMinOffset: 0 }),
        hva: createSingleSectionHvaVirtualFile(`${baseName}.hva`),
    };
}

/**
 * Generates Individual Explosive Loitering Munition Suicide Drone (`fpvdrn.vxl` + `fpvdrn.hva`).
 * Switchblade-600 / CH-901 style tubular fuselage + cyan EO seeker + crimson/gold HE warhead
 * + pop-out swept tandem wings + V-tail + rear pusher prop.
 * Grid: 36 (length, +X nose) x 34 (wingspan, Y) x 12 (height, +Z up).
 */
export function buildExplosiveDroneModel(): { vxl: VirtualFile; hva: VirtualFile } {
    const g = new VoxelGrid(36, 34, 12);
    const cy = g.centerY; // 16.5

    // 1. Sleek Tubular / Diamond Composite Fuselage + Seeker Nose + HE Warhead Band (x = 2..34)
    for (let x = 2; x <= 34; x++) {
        let rx = 2.4;
        let rz = 2.0;
        if (x >= 30) {
            const u = (35 - x) / 5.5;
            rx = Math.max(0.8, u * 2.3);
            rz = Math.max(0.8, u * 1.9);
        }
        else if (x <= 6) {
            const u = (x - 1) / 5.5;
            rx = Math.max(1.0, u * 2.2);
            rz = Math.max(1.0, u * 1.8);
        }

        for (let z = 3; z <= 8; z++) {
            const dz = (z - 5.5) / rz;
            for (let y = 0; y < g.sizeY; y++) {
                const absDy = Math.abs(y - cy);
                const dy = absDy / rx;
                if (dy * dy + dz * dz > 1.05) {
                    continue;
                }
                let c = z >= 6 ? 51 : 55; // Gunmetal composite drone body
                if (x >= 32) {
                    // Electro-Optical / IR camera gimbal dome
                    c = x >= 34 ? 43 : 193;
                }
                else if (x >= 25 && x <= 30) {
                    // High-Explosive fragmentation warhead band (crimson + gold collar)
                    c = x === 25 || x === 30 ? 188 : 201;
                }
                g.set(x, y, z, c);
            }
        }
    }

    // 2. Pop-Out Swept Front Main Wing (x = 17..24, absDy = 2.2..16.0, z = 6)
    for (let y = 0; y < g.sizeY; y++) {
        const absDy = Math.abs(y - cy);
        if (absDy < 2.2 || absDy > 16.0) {
            continue;
        }
        const spanT = (absDy - 2.2) / 13.8;
        const xLead = 24.2 - spanT * 4.2;
        const xTrail = 19.2 - spanT * 3.5;
        for (let x = Math.round(xTrail); x <= Math.round(xLead); x++) {
            let c = x >= xLead - 0.9 ? 46 : 52;
            if (spanT >= 0.72) {
                c = 24; // Player House-Color wingtips for instant swarm team visibility
            }
            g.set(x, y, 6, c);
        }
    }

    // 3. Pop-Out Rear Tandem Wing (x = 6..12, absDy = 2.0..12.0, z = 6)
    for (let y = 0; y < g.sizeY; y++) {
        const absDy = Math.abs(y - cy);
        if (absDy < 2.0 || absDy > 12.0) {
            continue;
        }
        const spanT = (absDy - 2.0) / 10.0;
        const xLead = 11.8 - spanT * 2.5;
        const xTrail = 7.5 - spanT * 2.0;
        for (let x = Math.round(xTrail); x <= Math.round(xLead); x++) {
            const c = spanT >= 0.78 ? 25 : 53;
            g.set(x, y, 6, c);
        }
    }

    // 4. Outward V-Tail Stabilizers (x = 3..8, z = 7..11)
    for (let z = 7; z <= 11; z++) {
        const hT = (z - 7) / 4.0;
        const cantDy = 1.8 + hT * 3.2;
        for (let x = 3 + Math.round(hT * 1.5); x <= 8 - Math.round(hT * 1.2); x++) {
            g.setSymY(x, cantDy, z, z === 11 ? 201 : 50);
        }
    }

    // 5. Rear Pusher Propeller & Electric/Booster Tail Thruster (x = 0..2)
    g.fillSymBox(1, 1, 0, 4.5, 5, 6, 36); // Horizontal blurred prop blade
    for (let z = 3; z <= 8; z++) {
        g.setSymY(1, 0, z, 36); // Vertical blurred prop blade
    }
    g.setSymY(0, 0, 5, 192);
    g.setSymY(0, 0, 6, 32);

    return {
        vxl: g.toVxlVirtualFile('fpvdrn.vxl', { scale: 0.80, zMinOffset: -4.4 }),
        hva: createSingleSectionHvaVirtualFile('fpvdrn.hva'),
    };
}

/**
 * Paints 60x48 Cameo Icon (`j35icon.shp`) for 歼-35隐身战机 using 3x3 supersampling (180x144).
 */
export function buildJ35Cameo(cameoPalette?: Palette): VirtualFile {
    const p = new CameoPainter();

    // High-altitude supersonic sky gradient (deep stratosphere navy -> azure -> golden horizon)
    p.fillVerticalGradient(16, 34, 68, 46, 88, 142, 148, 168, 192);

    // Sunlit cloud deck streaks
    p.fillCircle(35, 108, 34, 215, 224, 238, 0.35);
    p.fillCircle(82, 118, 42, 200, 214, 232, 0.32);
    p.fillCircle(142, 112, 36, 185, 202, 224, 0.3);

    // Twin supersonic afterburner contrails + shock glow (bottom-left)
    p.drawLine(14, 98, 56, 78, 9, 120, 190, 255, 0.42);
    p.drawLine(24, 108, 64, 86, 9, 120, 190, 255, 0.42);
    p.fillCircle(52, 80, 7.5, 255, 175, 70, 0.85);
    p.fillCircle(60, 88, 7.5, 255, 175, 70, 0.85);
    p.fillCircle(54, 79, 4.2, 220, 250, 255, 0.95);
    p.fillCircle(62, 87, 4.2, 220, 250, 255, 0.95);

    // Launched stealth air-to-surface missile streaking off lower wing bay!
    p.drawLine(78, 92, 152, 108, 4.5, 255, 225, 160, 0.55);
    p.drawLine(132, 104, 162, 110, 3.2, 235, 240, 248, 0.95);
    p.fillCircle(130, 103, 4.5, 255, 190, 75, 0.9);
    p.fillCircle(162, 110, 2.2, 220, 45, 45, 0.95);

    // Port (upper-left) swept stealth wing
    p.fillPolygon(
        [
            [68, 62],
            [42, 26],
            [66, 22],
            [106, 52],
        ],
        132,
        148,
        170
    );
    p.drawLine(43, 26, 66, 22, 2.2, 212, 224, 238, 0.9); // RAM pale edge

    // Starboard (lower-right) swept stealth wing (lit from above)
    p.fillPolygon(
        [
            [74, 76],
            [92, 114],
            [118, 108],
            [116, 66],
        ],
        112,
        128,
        152
    );
    p.drawLine(92, 114, 118, 108, 2.4, 205, 218, 234, 0.88);
    // Red star wing emblem
    p.fillCircle(102, 95, 4.5, 215, 42, 42, 0.92);
    p.fillCircle(102, 95, 1.8, 250, 210, 70, 0.9);

    // Outward-canted twin vertical tails
    p.fillPolygon(
        [
            [48, 68],
            [32, 42],
            [46, 40],
            [64, 62],
        ],
        146,
        162,
        184
    );
    p.fillPolygon(
        [
            [58, 78],
            [52, 50],
            [66, 47],
            [74, 72],
        ],
        122,
        138,
        162
    );
    // Red tail flash stripe
    p.drawLine(54, 56, 65, 53, 3.0, 210, 44, 44, 0.9);

    // Blended chined stealth fuselage + sharp radome nose pointing upper-right (166, 36)
    p.fillPolygon(
        [
            [48, 78],
            [82, 54],
            [136, 38],
            [168, 36],
            [140, 56],
            [86, 82],
            [56, 88],
        ],
        154,
        170,
        190
    );
    // Lower fuselage shadow below chine line
    p.fillPolygon(
        [
            [56, 88],
            [140, 56],
            [168, 36],
            [138, 64],
            [78, 90],
        ],
        78,
        92,
        114
    );
    // Dark composite radar nosecone
    p.fillPolygon(
        [
            [144, 38],
            [168, 36],
            [148, 52],
        ],
        58,
        66,
        80
    );
    // Crisp sunlit chine highlight line
    p.drawLine(56, 80, 165, 37, 2.2, 228, 238, 250, 0.85);

    // Iconic Gold/Amber ITO Stealth Bubble Canopy
    p.fillPolygon(
        [
            [102, 50],
            [120, 40],
            [138, 41],
            [126, 52],
        ],
        232,
        174,
        52
    );
    p.drawLine(114, 43, 131, 42, 2.5, 255, 238, 165, 0.92);

    p.applyRa2CameoFrame();
    return p.toShpVirtualFile('j35icon.shp', cameoPalette);
}

/**
 * Paints 60x48 Cameo Icon (`drswicon.shp`) for 无人机打击群 using 3x3 supersampling (180x144).
 */
export function buildDroneSwarmCameo(cameoPalette?: Palette): VirtualFile {
    const p = new CameoPainter();

    // Dramatic tactical dusk battlefield sky -> smoky horizon -> desert/asphalt ground
    p.fillVerticalGradient(24, 34, 48, 88, 72, 62, 52, 56, 48);

    // Warm rocket-launch glow behind launcher pod
    p.fillCircle(96, 62, 46, 255, 148, 52, 0.35);
    p.fillCircle(104, 56, 26, 255, 210, 110, 0.38);

    // 6x6 Armored Tactical Truck Chassis & Sloped Cab (facing right/upper-right)
    // Shadow under truck
    p.fillPolygon(
        [
            [18, 116],
            [146, 114],
            [156, 122],
            [12, 124],
        ],
        14,
        16,
        20,
        0.75
    );

    // Elevated 48-Cell Swarm Box Launcher Pod (angled upward right!)
    p.fillPolygon(
        [
            [16, 80],
            [86, 46],
            [104, 68],
            [32, 98],
        ],
        86,
        104,
        68
    );
    // Side armor highlight + red tactical chevron on pod
    p.fillPolygon(
        [
            [24, 88],
            [88, 58],
            [98, 70],
            [32, 98],
        ],
        64,
        78,
        52
    );
    p.drawLine(34, 86, 82, 63, 4.5, 198, 48, 42, 0.9);
    // Multi-tube honeycomb muzzle face (glowing armed cells!)
    p.fillPolygon(
        [
            [86, 46],
            [102, 42],
            [114, 64],
            [100, 70],
        ],
        48,
        54,
        60
    );
    for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 3; c++) {
            const cx = 92 + c * 5.5 + r * 2.2;
            const cyCell = 48 + r * 6.5 - c * 1.0;
            p.fillCircle(cx, cyCell, 2.0, (r + c) % 2 === 0 ? 255 : 235, (r + c) % 2 === 0 ? 190 : 65, 50, 0.95);
        }
    }

    // Armored Mengshi Cab (front-right: x = 92..154, y = 74..110)
    p.fillPolygon(
        [
            [88, 106],
            [92, 74],
            [122, 74],
            [152, 88],
            [154, 106],
        ],
        94,
        114,
        74
    );
    // Armored ballistic windshield (cyan-blue tint)
    p.fillPolygon(
        [
            [108, 77],
            [122, 77],
            [134, 87],
            [110, 87],
        ],
        90,
        175,
        225
    );
    // Headlight beam
    p.fillCircle(150, 96, 3.8, 255, 245, 190, 0.95);
    // Roof EO sensor turret
    p.fillCircle(104, 69, 4.5, 165, 175, 185, 0.95);
    p.fillCircle(106, 69, 2.0, 80, 225, 255, 0.95);

    // 3 heavy off-road wheels visible along side
    for (const wx of [34, 62, 124]) {
        p.fillCircle(wx, 110, 11.5, 28, 32, 36, 1);
        p.fillCircle(wx, 110, 5.5, 118, 126, 134, 1);
        p.fillCircle(wx, 110, 2.2, 60, 66, 72, 1);
    }

    // 3 Launched Tandem-Wing Suicide Drones streaking skyward out of the tubes!
    const drones: Array<[number, number, number]> = [
        [118, 42, 1.0],
        [146, 24, 1.15],
        [156, 52, 0.92],
    ];
    for (const [dx, dy, s] of drones) {
        // Launch smoke trail
        p.drawLine(98, 54, dx - 6 * s, dy + 4 * s, 3.5 * s, 255, 200, 120, 0.52);
        // Swept tandem wings
        p.drawLine(dx - 8 * s, dy - 7 * s, dx + 6 * s, dy + 8 * s, 2.8 * s, 215, 225, 238, 0.95);
        p.drawLine(dx - 11 * s, dy - 2 * s, dx - 2 * s, dy + 7 * s, 2.2 * s, 190, 202, 218, 0.9);
        // Drone fuselage + red warhead + cyan seeker tip
        p.drawLine(dx - 9 * s, dy + 5 * s, dx + 9 * s, dy - 4 * s, 3.4 * s, 92, 102, 116, 1);
        p.fillCircle(dx + 5 * s, dy - 2 * s, 2.6 * s, 230, 52, 48, 1);
        p.fillCircle(dx + 9 * s, dy - 4 * s, 2.0 * s, 110, 240, 255, 1);
    }

    p.applyRa2CameoFrame();
    return p.toShpVirtualFile('drswicon.shp', cameoPalette);
}

export function generateAllCustomUnitAssets(cameoPalette?: Palette): GeneratedCustomAssets {
    const j35 = buildJ35Model();
    const drswrm = buildDroneSwarmVehicleModel(true);
    const drswrmWo = buildDroneSwarmVehicleModel(false);
    const fpvdrn = buildExplosiveDroneModel();

    const j35Cameo = buildJ35Cameo(cameoPalette);
    const drswCameo = buildDroneSwarmCameo(cameoPalette);

    return {
        voxels: [j35.vxl, drswrm.vxl, drswrmWo.vxl, fpvdrn.vxl],
        hvas: [j35.hva, drswrm.hva, drswrmWo.hva, fpvdrn.hva],
        cameos: [j35Cameo, drswCameo],
    };
}
