// What the first start calls when it is only looked at (FirstStartTrialPage): the same
// functions as firstStartService, and none of them does anything. A new one that the
// page uses has to be added here; scripts/test-first-start.js says so.
export const keepStep = async () => {};
export const isDoneElsewhere = async () => false;
// "Kept", so the page goes on.
export const chooseGym = async () => true;
export const finishFirstStart = async () => {};
export const openHomeStep = async () => true;
export const leaveHomeStep = async () => {};
export const failHomeStep = async () => {};
