// Fixed source timings are separate from reversible development assumptions.
export const APPROVED_KIT = Object.freeze({
  timerDelay:10, timerBlind:3, extraCheckTime:3, trapCountdown:15, trackDart:30,
  crouchInterval:5, crouchCap:3, toxinLife:30, toxinExposure:4, overdoseTime:60,
  decoyLife:30, fireLife:30, fireworkStun:3, complaintLife:30, heldVials:1,
  repairStacks:2, upgradeUses:1,
});
export const DEV_KIT = Object.freeze({
  cooldown:24, channel:2, manualOverride:6, release:4, throwDistance:6, projectileSpeed:12,
  hitRadius:.85, fieldRadius:2.5, trapRadius:.65, maxOwned:5, trapLifetime:90,
  sigilReach:10, sigilRadius:3.9, apparitionEvery:6, borrowedRepairBonus:.08,
  rabbitSpeed:1.055, hareSpeed:1.35, hopDistance:1.3, hopTime:.42,
  specialistSpeed:1.10, injuryWorkSpeed:1.22, carrySpeed:.58, phantomSpeed:.68,
  neonLife:55, glowPoolLife:5, afterglowSpeed:1.08, blindResistance:.55,
  stunt:3, brief:4, exhaust:9, muffledLife:35, remnantMemory:5, paperLife:14,
  toxinFieldLife:12, adversityRadius:5, reducedParanoia:.72,
  missedProgressSeconds:4, recklessRamp:1.3, recklessCrashSeconds:5, recklessCrashSpeed:.83,
  checkRange:6, fastestCheck:5, glitchInterval:9, glitchLife:.9,
  glowSupplyCap:3, consumeInhibitor:true,
  antidoteCrates:5, compoundCrates:5, doorReach:2.15, sensorThrow:2,
  projectileBasicRange:7, projectileBasicWidth:.54, projectileBasicWindup:.75, pocketWatchRange:1.65,
  apparitionLife:1, fieldRefresh:.18, neonFootstepInterval:.65,
  neonPalette:Object.freeze([0xec5da3,0xa9ee4a,0x63dcf5,0xab83ec,0xf4db60,0xe99a5d]),
});
