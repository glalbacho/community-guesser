import {initializeApp} from "@firebase/app";
import {
  createUserWithEmailAndPassword, getAuth, onAuthStateChanged, reload,
  sendEmailVerification, sendPasswordResetEmail, signInWithEmailAndPassword, signOut,
  ActionCodeURL, EmailAuthProvider, isSignInWithEmailLink, reauthenticateWithCredential, signInWithEmailLink
} from "@firebase/auth";
import {CHARACTERS} from "../src/characters.js";
import {firebaseConfig} from "./firebase-project.js";
import {
  clearPendingScoreClaim, guestScoreCode, latestGuestScore, pendingScoreClaim, queueScoreClaim, rememberGuestScore
} from "./guest-score-codes.js";

const auth = getAuth(initializeApp(firebaseConfig));
const $ = id => document.getElementById(id);
const dialog = $("account-dialog");
const credentialsForm = $("account-credentials");
const profileForm = $("account-profile");
const scoreClaimForm = $("account-score-claim");
const scoreCodeInput = scoreClaimForm.elements.code;
const scoreClaimSubmit = $("account-claim-submit");
const emailInput = credentialsForm.elements.email;
const passwordInput = credentialsForm.elements.password;
const nicknameInput = profileForm.elements.nickname;
const favoriteEpisodeInput = profileForm.elements.favoriteEpisode;
const leastFavoriteEpisodeInput = profileForm.elements.leastFavoriteEpisode;
const favoriteCharacterInput = profileForm.elements.favoriteCharacter;
const shareStatsInput = profileForm.elements.shareStats;
const publicProfileLink = $("account-public-profile");
const accountMenuActions = $("account-menu-actions");
const editProfileButton = $("account-edit-profile");
const publicProfileEdit = $("public-profile-edit");
const verifyPanel = $("account-verify");
const signOutButton = $("account-sign-out");
const message = $("account-message");
const deleteForm=$("account-delete-confirm");
const deleteSubmit=$("account-delete-submit");
const recoveryForm=$("account-recovery");
const recoverySubmit=$("account-recovery-submit");
const openButtons = document.querySelectorAll("[data-open-account]");
const busyButtons = [
  $("account-submit"), $("account-change-mode"), $("account-reset"),
  $("account-check"), $("account-resend"), profileForm.querySelector("button"), signOutButton,
  recoverySubmit,$("account-recovery-send")
];
const seasons = new Map();
for (const episode of window.COMMUNITY_EPISODES || []) {
  const season = Number(episode.id.slice(1, 3));
  if (!seasons.has(season)) {
    const group = document.createElement("optgroup");
    group.label = "Season " + season;
    seasons.set(season, group);
    favoriteEpisodeInput.append(group);
  }
  seasons.get(season).append(new Option(`${episode.title} · ${episode.id}`, episode.id));
}
for (const group of seasons.values()) leastFavoriteEpisodeInput.append(group.cloneNode(true));
const characterPriority = [
  "Jeffrey Winger", "Britta Perry", "Abed Nadir", "Annie Edison",
  "Troy Barnes", "Shirley Bennett", "Pierce Hawthorne", "Ben Chang", "Dean Pelton",
  "Buzz Hickey", "Frankie Dart", "Elroy Patashnik",
  "Ian Duncan", "Leonard", "Magnitude", "Garrett Lambert", "Star-Burns",
  "Neil", "Vicki Cooper", "Todd Jacobson", "Officer Cackowski",
  "Vice Dean Laybourne", "Dean Spreck", "Michelle Slater", "Vaughn Miller",
  "Rich Stephenson", "Andre Bennett", "Rachel", "Subway", "Annie Kim"
];
const characterRanks = new Map(characterPriority.map((name, index) => [name, index]));
const characterNames = CHARACTERS.map(([name]) => name).sort((a, b) =>
  (characterRanks.get(a) ?? Infinity) - (characterRanks.get(b) ?? Infinity) ||
  a.localeCompare(b, "en"));
for (const name of characterNames) {
  favoriteCharacterInput.append(new Option(name, name));
}
let mode = "sign-in";
let profile = null;
let profileVersion = 0;
let busy = false;
let editingProfile = false;
let loadingProfile = false;
let enteringClaimCode = false;
let redeemingScore = false;
let canDelete=false, deletionDeadline=null, confirmingDeletion=false, recoveryUser=null;
let soloAuthReady = false, lastSoloAccountId;

const continuation = new URL("/", location.origin);
continuation.searchParams.set("account", "1");
const actionSettings = {url: continuation.href};
const returnUrl = new URL(location.href);
const returningFromEmail = returnUrl.searchParams.get("account") === "1";
function emailRecoveryToken(url){
  if(!isSignInWithEmailLink(auth,url.href))return null;
  try{
    const continuation=new URL(ActionCodeURL.parseLink(url.href)?.continueUrl||url.href,url);
    const token=continuation.searchParams.get("recoverAccount");
    return continuation.origin===location.origin&&/^[a-f0-9]{64}$/.test(token||"")?token:null;
  }catch(_){return null;}
}
const recoveryToken=emailRecoveryToken(returnUrl);
let recoveryLink=recoveryToken?returnUrl.href:null;

function showMessage(text = "", error = false) {
  message.textContent = text;
  message.classList.toggle("account-error", error);
}

function friendlyError(error) {
  if (!error.code) return error.message || "Something went wrong. Please try again.";
  switch (error.code) {
    case "auth/invalid-email": return "Enter a valid email address.";
    case "auth/weak-password":
    case "auth/password-does-not-meet-requirements": return "Choose a longer password and try again.";
    case "auth/invalid-credential":
    case "auth/user-not-found":
    case "auth/wrong-password":
    case "auth/user-disabled": return "The email address or password is incorrect.";
    case "auth/email-already-in-use": return "Could not create an account. Try signing in or resetting your password.";
    case "auth/too-many-requests": return "Too many attempts. Please wait a moment before trying again.";
    case "auth/network-request-failed": return "Could not reach sign-in. Check your connection and try again.";
    default: return "Could not complete the account request. Please try again.";
  }
}

async function run(action) {
  if (busy) return;
  busy = true;
  for (const button of busyButtons) button.disabled = true;
  showMessage();
  try {
    await action();
  } catch (error) {
    showMessage(friendlyError(error), true);
  } finally {
    busy = false;
    for (const button of busyButtons) button.disabled = false;
    deleteSubmit.disabled=deleteForm.elements.confirmation.value!=="DELETE"||!deleteForm.elements.password.value;
  }
}

function render() {
  const user = auth.currentUser;
  const needsVerification = user && !user.emailVerified;
  const creating = mode === "register";
  const resetting = mode === "reset";
  const recovering=!!recoveryLink;
  const pending=Boolean(user&&deletionDeadline);
  const normalAccount=!pending&&!confirmingDeletion&&!recovering;
  const accountTitle = editingProfile ? "Edit profile" : enteringClaimCode ? "Claim a guest score" : "Account";
  const title = recovering?"Restore account":pending?"Account pending deletion":confirmingDeletion?"Delete account"
    :user ? (needsVerification ? "Confirm your email" : accountTitle)
    : creating ? "Create an account" : resetting ? "Reset password" : "Sign in";
  $("account-title").textContent = title;
  credentialsForm.hidden = Boolean(user)||recovering;
  verifyPanel.hidden = !needsVerification||recovering;
  accountMenuActions.hidden = !normalAccount||!user?.emailVerified || editingProfile || enteringClaimCode;
  profileForm.hidden = !normalAccount||!user?.emailVerified || !editingProfile;
  scoreClaimForm.hidden = !normalAccount||!user?.emailVerified || !enteringClaimCode;
  $("account-deletion-options").hidden=accountMenuActions.hidden||!canDelete||loadingProfile;
  deleteForm.hidden=!confirmingDeletion||!user?.emailVerified||pending||recovering;
  $("account-deletion-pending").hidden=!pending||recovering;
  $("account-deletion-until").textContent=pending?new Date(deletionDeadline).toLocaleString(undefined,{dateStyle:"medium",timeStyle:"short"}):"";
  recoveryForm.hidden=!recovering;
  scoreClaimSubmit.disabled = redeemingScore;
  editProfileButton.disabled = loadingProfile;
  $("account-claim-score").disabled = loadingProfile;
  signOutButton.hidden = !user || editingProfile || enteringClaimCode || confirmingDeletion || recovering;
  $("account-verify-email").textContent = needsVerification ? user.email : "";
  $("account-password-label").hidden = resetting;
  passwordInput.disabled = resetting;
  passwordInput.autocomplete = creating ? "new-password" : "current-password";
  $("account-submit").textContent = resetting ? "Send reset link" : title;
  $("account-change-mode").textContent = mode === "sign-in" ? "Create an account" : "Back to sign in";
  $("account-reset").hidden = mode !== "sign-in";
  $("mp-account-status").textContent = profile ? "Playing as " + profile.nickname
    : needsVerification ? "Email confirmation pending"
    : pending ? "Account pending deletion"
    : user ? "Set a nickname to play with your account" : "Playing as a guest";
  for (const button of openButtons) button.textContent = user ? "Account" : "Sign in";
  updatePublicProfileEdit();
  const soloAccountId=user?.emailVerified&&!pending&&!recovering?user.uid:null;
  if(soloAuthReady&&soloAccountId!==lastSoloAccountId){
    lastSoloAccountId=soloAccountId;
    document.dispatchEvent(new CustomEvent("community:solo-account",{detail:{signedIn:soloAccountId!==null}}));
  }
}

function updatePublicProfileEdit() {
  publicProfileEdit.hidden = !profile?.profileId || ![profile.profileId,profile.profileSlug]
    .some(reference=>reference&&location.hash==="#/profile/"+encodeURIComponent(reference));
}

function setProfile(nextProfile) {
  const previousNickname = profile?.nickname || "";
  const previousProfileId = profile?.profileId;
  const previousProfileSlug = profile?.profileSlug;
  profile = nextProfile;
  const nickname = profile?.nickname || "";
  nicknameInput.value = nickname;
  publicProfileLink.hidden = !profile?.profileId;
  if (profile?.profileId) publicProfileLink.href = "#/profile/" + encodeURIComponent(profile.profileSlug||profile.profileId);
  else publicProfileLink.removeAttribute("href");
  render();
  if (nickname !== previousNickname)
    document.dispatchEvent(new CustomEvent("community:account-profile", {detail: {nickname}}));
  if (previousProfileId !== profile?.profileId)
    document.dispatchEvent(new CustomEvent("community:profile-access", {detail: {previousProfileId,previousProfileSlug,
      profileId:profile?.profileId,profileSlug:profile?.profileSlug}}));
}

function setMode(nextMode) {
  mode = nextMode;
  passwordInput.value = "";
  showMessage();
  render();
  emailInput.focus();
}

function openAccount(edit = false) {
  if (edit && (!auth.currentUser?.emailVerified || loadingProfile || deletionDeadline)) return;
  confirmingDeletion=false;
  editingProfile = edit;
  enteringClaimCode = false;
  showMessage();
  if (edit) {
    nicknameInput.value = profile?.nickname || "";
    favoriteEpisodeInput.value = profile?.favoriteEpisode || "";
    leastFavoriteEpisodeInput.value = profile?.leastFavoriteEpisode || "";
    favoriteCharacterInput.value = profile?.favoriteCharacter || "";
    shareStatsInput.checked = profile?.shareStats ?? true;
  }
  render();
  if (!dialog.open) dialog.showModal();
  if (recoveryLink) recoveryForm.elements.email.focus();
  else if (!auth.currentUser) emailInput.focus();
  else if (edit) nicknameInput.focus();
  else if (profile?.profileId) publicProfileLink.focus();
}

async function requestProfile(user, changes) {
  const writing = changes !== undefined;
  const headers = {Authorization: "Bearer " + await user.getIdToken()};
  if (writing) headers["Content-Type"] = "application/json";
  const response = await fetch("/api/profile", {
    method: writing ? "PUT" : "GET",
    headers,
    cache: "no-store",
    ...(writing ? {body: JSON.stringify(changes)} : {})
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Could not load your profile. Please retry.");
  return data;
}

async function loadProfile(user) {
  const version = ++profileVersion;
  loadingProfile = Boolean(user?.emailVerified);
  deletionDeadline=null;
  canDelete=false;
  setProfile(null);
  if (!user?.emailVerified) return;
  try {
    const saved = await requestProfile(user);
    if (version !== profileVersion) return;
    loadingProfile = false;
    deletionDeadline=saved.deletionDeadline??null;
    canDelete=saved.canDelete===true;
    setProfile(saved.profile);
    if(deletionDeadline&&!recoveryLink){
      openAccount();
      return;
    }
    await continueScoreClaim();
  } catch (error) {
    if (version === profileVersion) showMessage(friendlyError(error), true);
  } finally {
    if (version === profileVersion) {
      loadingProfile = false;
      render();
    }
  }
}

function openScoreClaim(code = latestGuestScore()) {
  if(deletionDeadline)return openAccount();
  editingProfile = false;
  enteringClaimCode = true;
  scoreCodeInput.value = code;
  showMessage();
  render();
  if (!dialog.open) dialog.showModal();
  scoreCodeInput.focus();
}

async function redeemGuestScore(code) {
  if (redeemingScore) return;
  const user = auth.currentUser;
  if (!user?.emailVerified || !profile) return;
  redeemingScore = true;
  render();
  showMessage("Adding your score…");
  try {
    const token = await user.getIdToken();
    if (auth.currentUser !== user) return;
    const response = await fetch("/api/ranking-claim", {
      method: "POST",
      headers: {Authorization: "Bearer " + token, "Content-Type": "application/json"},
      body: JSON.stringify({code})
    });
    const result = await response.json();
    if (!response.ok) {
      if ([400, 404, 409].includes(response.status)) clearPendingScoreClaim(code, true);
      throw new Error(result.error || "Could not add this score. Please retry.");
    }
    clearPendingScoreClaim(code, true);
    if (auth.currentUser !== user) return;
    enteringClaimCode = false;
    scoreCodeInput.value = "";
    render();
    showMessage("Score added to your profile.");
    publicProfileLink.focus();
    document.dispatchEvent(new CustomEvent("community:ranking-claimed", {detail: result}));
  } catch (error) {
    if (auth.currentUser === user) showMessage(friendlyError(error), true);
  } finally {
    redeemingScore = false;
    render();
  }
}

async function continueScoreClaim() {
  const code = pendingScoreClaim();
  if (!code || !auth.currentUser?.emailVerified || loadingProfile || deletionDeadline || recoveryLink) return false;
  if (redeemingScore) return true;
  if (!profile) {
    openAccount(true);
    showMessage("Choose a nickname to finish adding your score.");
    return true;
  }
  openScoreClaim(code);
  await redeemGuestScore(code);
  return true;
}

for (const button of openButtons) button.addEventListener("click", () => {
  if ($("menu-toggle").getAttribute("aria-expanded") === "true") $("menu-close").click();
  openAccount();
});
editProfileButton.addEventListener("click", () => openAccount(true));
publicProfileEdit.addEventListener("click", () => openAccount(true));
$("account-claim-score").addEventListener("click", () => openScoreClaim());
$("account-claim-back").addEventListener("click", () => {
  clearPendingScoreClaim(scoreCodeInput.value.trim().toLowerCase());
  openAccount();
});
scoreClaimForm.addEventListener("submit", event => {
  event.preventDefault();
  const code = scoreCodeInput.value.trim().toLowerCase();
  if (!code) return;
  if (!profile) {
    queueScoreClaim(code);
    void continueScoreClaim();
  } else void redeemGuestScore(code);
});
window.addEventListener("hashchange", updatePublicProfileEdit);
document.addEventListener("community:profile-viewed",updatePublicProfileEdit);
publicProfileLink.addEventListener("click", () => dialog.close());
dialog.addEventListener("close", () => {
  passwordInput.value="";
  deleteForm.reset();
  deleteSubmit.disabled=true;
  $("account-deletion-options").open=false;
});
$("account-change-mode").addEventListener("click", () => setMode(mode === "sign-in" ? "register" : "sign-in"));
$("account-reset").addEventListener("click", () => setMode("reset"));

credentialsForm.addEventListener("submit", event => {
  event.preventDefault();
  run(async () => {
    const email = emailInput.value.trim();
    const password = passwordInput.value;
    if (mode === "reset") {
      try {
        await sendPasswordResetEmail(auth, email, actionSettings);
      } catch (error) {
        if (error.code !== "auth/user-not-found") throw error;
      }
      showMessage("If an account exists for that address, a password reset link is on its way.");
    } else if (mode === "register") {
      const {user} = await createUserWithEmailAndPassword(auth, email, password);
      passwordInput.value = "";
      await sendEmailVerification(user, actionSettings);
      showMessage("Verification email sent.");
    } else {
      const addingGuestScore = Boolean(pendingScoreClaim());
      await signInWithEmailAndPassword(auth, email, password);
      passwordInput.value = "";
      if (!addingGuestScore) dialog.close();
    }
  });
});

$("account-resend").addEventListener("click", () => run(async () => {
  const user = auth.currentUser;
  if (!user) return;
  await sendEmailVerification(user, actionSettings);
  showMessage("Verification email sent.");
}));

$("account-check").addEventListener("click", () => run(async () => {
  const user = auth.currentUser;
  if (!user) return;
  await reload(user);
  if (!user.emailVerified) {
    showMessage("Email confirmation is still pending. Open the link in your inbox.");
    return;
  }
  await user.getIdToken(true);
  await loadProfile(user);
  if (editingProfile || enteringClaimCode) return;
  if (profile?.profileId) publicProfileLink.focus();
  else editProfileButton.focus();
}));

profileForm.addEventListener("submit", event => {
  event.preventDefault();
  run(async () => {
    const user = auth.currentUser;
    if (!user?.emailVerified) return;
    const version = ++profileVersion;
    const {profile:savedProfile} = await requestProfile(user, {
      nickname: nicknameInput.value.normalize("NFC"),
      favoriteEpisode: favoriteEpisodeInput.value || null,
      leastFavoriteEpisode: leastFavoriteEpisodeInput.value || null,
      favoriteCharacter: favoriteCharacterInput.value || null,
      shareStats: shareStatsInput.checked
    });
    if (version !== profileVersion) return;
    setProfile(savedProfile);
    if (!await continueScoreClaim()) dialog.close();
    document.dispatchEvent(new CustomEvent("community:profile-saved", {detail: savedProfile}));
  });
});

async function deletionRequest(action,user,details={}){
  const headers={"Content-Type":"application/json"};
  if(user)headers.Authorization="Bearer "+await user.getIdToken();
  const response=await fetch("/api/account-deletion",{method:"POST",headers,cache:"no-store",body:JSON.stringify({action,...details})});
  const result=await response.json();
  if(!response.ok)throw new Error(result.error||"Could not complete the account request.");
  return result;
}

$("account-delete-open").addEventListener("click",()=>{
  if(!canDelete||!auth.currentUser?.emailVerified||deletionDeadline)return;
  confirmingDeletion=true;
  deleteForm.reset();
  deleteSubmit.disabled=true;
  showMessage();
  render();
  $("account-delete-cancel").focus();
});
$("account-delete-cancel").addEventListener("click",()=>{
  deleteForm.reset();
  openAccount();
  $("account-delete-open").focus();
});
deleteForm.addEventListener("input",()=>{
  deleteSubmit.disabled=busy||deleteForm.elements.confirmation.value!=="DELETE"||!deleteForm.elements.password.value;
});
deleteForm.addEventListener("submit",event=>{
  event.preventDefault();
  run(async()=>{
    const user=auth.currentUser;
    if(!confirmingDeletion||!canDelete||!user?.emailVerified||deleteForm.elements.confirmation.value!=="DELETE")return;
    deleteSubmit.disabled=true;
    const password=deleteForm.elements.password.value;
    deleteForm.elements.password.value="";
    await reauthenticateWithCredential(user,EmailAuthProvider.credential(user.email,password));
    await user.getIdToken(true);
    if(auth.currentUser!==user)return;
    const {deadline}=await deletionRequest("request",user,{confirmation:"DELETE"});
    deletionDeadline=deadline;
    confirmingDeletion=false;
    deleteForm.reset();
    setProfile(null);
    showMessage("Deletion scheduled. Check your email for the recovery link.");
  });
});
$("account-recovery-send").addEventListener("click",()=>run(async()=>{
  if(!deletionDeadline||!auth.currentUser?.emailVerified)return;
  await deletionRequest("resend",auth.currentUser);
  showMessage("A new recovery link is on its way to your email.");
}));
$("account-recovery-cancel").addEventListener("click",()=>{
  recoveryLink=null;
  recoveryUser=null;
  openAccount();
});
recoveryForm.addEventListener("submit",event=>{
  event.preventDefault();
  run(async()=>{
    if(!recoveryLink)return;
    await deletionRequest("check",null,{token:recoveryToken});
    const email=recoveryForm.elements.email.value.trim();
    if(!recoveryUser||recoveryUser!==auth.currentUser)
      recoveryUser=(await signInWithEmailLink(auth,email,recoveryLink)).user;
    await deletionRequest("restore",recoveryUser,{token:recoveryToken});
    const user=recoveryUser;
    recoveryLink=null;
    recoveryUser=null;
    recoveryForm.reset();
    await loadProfile(user);
    showMessage("Your account and public profile are restored.");
  });
});

signOutButton.addEventListener("click", () => run(async () => {
  await signOut(auth);
  clearPendingScoreClaim(pendingScoreClaim());
  mode = "sign-in";
  dialog.close();
}));

onAuthStateChanged(auth, async user => {
  if (returningFromEmail && user && !user.emailVerified) {
    try {
      await reload(user);
      if (user.emailVerified) await user.getIdToken(true);
    } catch (error) {
      showMessage(friendlyError(error), true);
    }
  }
  if (auth.currentUser === user) {
    soloAuthReady = true;
    await loadProfile(user);
  }
});

window.COMMUNITY_ACCOUNT = {
  guestScoreCode,
  rememberGuestScore,
  addGuestScore(code) {
    queueScoreClaim(code);
    openAccount();
    if (!auth.currentUser) showMessage("Sign in or create an account to add your score.");
    else void continueScoreClaim();
  },
  async playStatsToken(reference) {
    await auth.authStateReady();
    const user = auth.currentUser;
    if (!user?.emailVerified || deletionDeadline ||
      (reference&&reference!==profile?.profileId&&reference!==profile?.profileSlug)) return null;
    const token = await user.getIdToken();
    return auth.currentUser === user ? token : null;
  },
  async lobbyToken() {
    const user = auth.currentUser;
    return user?.emailVerified && profile ? user.getIdToken() : null;
  },
  async rankingToken() {
    await auth.authStateReady();
    const user = auth.currentUser;
    if (!user) return null;
    if (deletionDeadline) throw new Error("Restore your account before saving a score.");
    if (!user.emailVerified) throw new Error("Confirm your email in Account, then retry saving your score.");
    return user.getIdToken();
  }
};

if(recoveryLink){
  for(const key of ["apiKey","oobCode","mode","continueUrl","lang","recoverAccount"])returnUrl.searchParams.delete(key);
  history.replaceState(history.state,"",returnUrl);
  auth.authStateReady().then(()=>openAccount());
}else if (returningFromEmail) {
  returnUrl.searchParams.delete("account");
  history.replaceState(history.state, "", returnUrl);
  auth.authStateReady().then(() => {
    if (!auth.currentUser) openAccount();
  });
}
