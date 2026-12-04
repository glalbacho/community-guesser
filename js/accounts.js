import {initializeApp} from "@firebase/app";
import {
  createUserWithEmailAndPassword, getAuth, onAuthStateChanged, reload,
  sendEmailVerification, sendPasswordResetEmail, signInWithEmailAndPassword, signOut
} from "@firebase/auth";
import {firebaseConfig} from "./firebase-project.js";

const auth = getAuth(initializeApp(firebaseConfig));
const $ = id => document.getElementById(id);
const dialog = $("account-dialog");
const credentialsForm = $("account-credentials");
const profileForm = $("account-profile");
const emailInput = credentialsForm.elements.email;
const passwordInput = credentialsForm.elements.password;
const nicknameInput = profileForm.elements.nickname;
const publicProfileLink = $("account-public-profile");
const accountMenuActions = $("account-menu-actions");
const editProfileButton = $("account-edit-profile");
const publicProfileEdit = $("public-profile-edit");
const verifyPanel = $("account-verify");
const signOutButton = $("account-sign-out");
const message = $("account-message");
const openButtons = document.querySelectorAll("[data-open-account]");
const busyButtons = [
  $("account-submit"), $("account-change-mode"), $("account-reset"),
  $("account-check"), $("account-resend"), profileForm.querySelector("button"), signOutButton
];
let mode = "sign-in";
let profile = null;
let profileVersion = 0;
let busy = false;
let editingProfile = false;
let loadingProfile = false;

const continuation = new URL("/", location.origin);
continuation.searchParams.set("account", "1");
const actionSettings = {url: continuation.href};
const returnUrl = new URL(location.href);
const returningFromEmail = returnUrl.searchParams.get("account") === "1";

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
  }
}

function render() {
  const user = auth.currentUser;
  const needsVerification = user && !user.emailVerified;
  const creating = mode === "register";
  const resetting = mode === "reset";
  const title = user ? (needsVerification ? "Confirm your email" : editingProfile ? "Edit profile" : "Account")
    : creating ? "Create an account" : resetting ? "Reset password" : "Sign in";
  $("account-title").textContent = title;
  credentialsForm.hidden = Boolean(user);
  verifyPanel.hidden = !needsVerification;
  accountMenuActions.hidden = !user?.emailVerified || editingProfile;
  profileForm.hidden = !user?.emailVerified || !editingProfile;
  editProfileButton.disabled = loadingProfile;
  signOutButton.hidden = !user || editingProfile;
  $("account-verify-email").textContent = needsVerification ? user.email : "";
  $("account-password-label").hidden = resetting;
  passwordInput.disabled = resetting;
  passwordInput.autocomplete = creating ? "new-password" : "current-password";
  $("account-submit").textContent = resetting ? "Send reset link" : title;
  $("account-change-mode").textContent = mode === "sign-in" ? "Create an account" : "Back to sign in";
  $("account-reset").hidden = mode !== "sign-in";
  $("mp-account-status").textContent = profile ? "Playing as " + profile.nickname
    : needsVerification ? "Email confirmation pending"
    : user ? "Set a nickname to play with your account" : "Playing as a guest";
  for (const button of openButtons) button.textContent = user ? "Account" : "Sign in";
  updatePublicProfileEdit();
}

function updatePublicProfileEdit() {
  publicProfileEdit.hidden = !profile?.profileId || location.hash !== "#/profile/" + profile.profileId;
}

function setProfile(nextProfile) {
  const previousNickname = profile?.nickname || "";
  profile = nextProfile;
  const nickname = profile?.nickname || "";
  nicknameInput.value = nickname;
  publicProfileLink.hidden = !profile?.profileId;
  if (profile?.profileId) publicProfileLink.href = "#/profile/" + profile.profileId;
  else publicProfileLink.removeAttribute("href");
  render();
  if (nickname !== previousNickname)
    document.dispatchEvent(new CustomEvent("community:account-profile", {detail: {nickname}}));
}

function setMode(nextMode) {
  mode = nextMode;
  passwordInput.value = "";
  showMessage();
  render();
  emailInput.focus();
}

function openAccount(edit = false) {
  if (edit && (!auth.currentUser?.emailVerified || loadingProfile)) return;
  editingProfile = edit;
  showMessage();
  if (edit) nicknameInput.value = profile?.nickname || "";
  render();
  if (!dialog.open) dialog.showModal();
  if (!auth.currentUser) emailInput.focus();
  else if (edit) nicknameInput.focus();
  else if (profile?.profileId) publicProfileLink.focus();
}

async function requestProfile(user, nickname) {
  const writing = nickname !== undefined;
  const headers = {Authorization: "Bearer " + await user.getIdToken()};
  if (writing) headers["Content-Type"] = "application/json";
  const response = await fetch("/api/profile", {
    method: writing ? "PUT" : "GET",
    headers,
    cache: "no-store",
    ...(writing ? {body: JSON.stringify({nickname})} : {})
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Could not load your profile. Please retry.");
  return data.profile;
}

async function loadProfile(user) {
  const version = ++profileVersion;
  loadingProfile = Boolean(user?.emailVerified);
  setProfile(null);
  if (!user?.emailVerified) return;
  try {
    const savedProfile = await requestProfile(user);
    if (version === profileVersion) setProfile(savedProfile);
  } catch (error) {
    if (version === profileVersion) showMessage(friendlyError(error), true);
  } finally {
    if (version === profileVersion) {
      loadingProfile = false;
      render();
    }
  }
}

for (const button of openButtons) button.addEventListener("click", () => {
  if ($("menu-toggle").getAttribute("aria-expanded") === "true") $("menu-close").click();
  openAccount();
});
editProfileButton.addEventListener("click", () => openAccount(true));
publicProfileEdit.addEventListener("click", () => openAccount(true));
window.addEventListener("hashchange", updatePublicProfileEdit);
publicProfileLink.addEventListener("click", () => dialog.close());
dialog.addEventListener("close", () => { passwordInput.value = ""; });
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
      await signInWithEmailAndPassword(auth, email, password);
      passwordInput.value = "";
      dialog.close();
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
  if (profile?.profileId) publicProfileLink.focus();
  else editProfileButton.focus();
}));

profileForm.addEventListener("submit", event => {
  event.preventDefault();
  run(async () => {
    const user = auth.currentUser;
    if (!user?.emailVerified) return;
    const version = ++profileVersion;
    const savedProfile = await requestProfile(user, nicknameInput.value);
    if (version !== profileVersion) return;
    setProfile(savedProfile);
    dialog.close();
    document.dispatchEvent(new CustomEvent("community:profile-saved", {detail: savedProfile}));
  });
});

signOutButton.addEventListener("click", () => run(async () => {
  await signOut(auth);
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
  if (auth.currentUser === user) await loadProfile(user);
});

window.COMMUNITY_ACCOUNT = {
  async lobbyToken() {
    const user = auth.currentUser;
    return user?.emailVerified && profile ? user.getIdToken() : null;
  },
  async rankingToken() {
    await auth.authStateReady();
    const user = auth.currentUser;
    if (!user) return null;
    if (!user.emailVerified) throw new Error("Confirm your email in Account, then retry saving your score.");
    return user.getIdToken();
  }
};

if (returningFromEmail) {
  returnUrl.searchParams.delete("account");
  history.replaceState(history.state, "", returnUrl);
  auth.authStateReady().then(() => {
    if (!auth.currentUser) openAccount();
  });
}
