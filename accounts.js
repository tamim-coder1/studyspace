import { setupMessage, supabaseConfigured } from './supabase-client.js';

const $ = (selector) => document.querySelector(selector);
const safeMessage = (error, fallback = 'Could not complete that request. Please try again.') => {
  const message = String(error?.message || '');
  if (/invalid login credentials/i.test(message)) return 'Email or password was not recognized.';
  if (/already registered|user already exists/i.test(message)) return 'An account already exists for this email. Try signing in.';
  if (/password should be at least|weak password/i.test(message)) return 'Use a stronger password (at least 10 characters).';
  if (/email not confirmed/i.test(message)) return 'Please verify your email using the link we sent you.';
  if (/duplicate key|profiles_handle_key/i.test(message)) return 'That username is already taken.';
  return fallback;
};

export function initAccounts(supabase) {
  const authDialog = $('#authDialog');
  const profileDialog = $('#profileDialog');
  const authButton = $('#authButton');
  const profileButton = $('#profileButton');
  const authForm = $('#authForm');
  const authMessage = $('#authMessage');
  const profileMessage = $('#profileMessage');
  const authTabs = [...document.querySelectorAll('.auth-tab')];
  let user = null;
  let profile = null;
  let mode = 'signin';
  const listeners = new Set();

  function emit() {
    for (const listener of listeners) listener({ user, profile });
  }

  function setHeader() {
    const signedIn = Boolean(user);
    authButton.hidden = signedIn;
    profileButton.hidden = !signedIn;
    if (signedIn) {
      const name = profile?.display_name || user.email || 'Student';
      profileButton.textContent = [...name.trim()][0]?.toUpperCase() || 'S';
      profileButton.title = name;
      profileButton.classList.remove('profile-accent-violet', 'profile-accent-blue', 'profile-accent-sage', 'profile-accent-rose', 'profile-accent-amber');
      const accents = ['violet', 'blue', 'sage', 'rose', 'amber'];
      profileButton.classList.add(`profile-accent-${accents.includes(profile?.avatar_color) ? profile.avatar_color : 'violet'}`);
    }
  }

  async function loadProfile() {
    if (!supabase || !user) { profile = null; setHeader(); return; }
    const { data, error } = await supabase.from('profiles')
      .select('id,handle,display_name,bio,visibility,avatar_color')
      .eq('id', user.id).maybeSingle();
    if (error) {
      profile = null;
      $('#profileMessage').textContent = 'Profile is not ready. Apply the database migration, then try again.';
    } else {
      profile = data;
      if (data) fillProfileForm(data);
    }
    setHeader();
    emit();
  }

  function publishSession(nextUser) {
    user = nextUser || null;
    profile = null;
    setHeader();
    emit();
    // Keep the auth event callback synchronous; fetch the profile after Supabase releases its auth lock.
    window.setTimeout(() => { void loadProfile(); }, 0);
  }

  function setMode(nextMode) {
    mode = nextMode;
    const isSignup = mode === 'signup';
    const isRecovery = mode === 'recovery';
    authTabs.forEach((tab) => {
      const active = tab.dataset.authMode === mode || (isRecovery && tab.dataset.authMode === 'signin');
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', String(active));
    });
    $('#authTitle').textContent = isSignup ? 'Create your account' : isRecovery ? 'Choose a new password' : 'Welcome back';
    $('#displayNameField').hidden = !isSignup;
    $('#authEmail').closest('.form-field').hidden = isRecovery;
    $('#authEmail').required = !isRecovery;
    $('#forgotPassword').hidden = isSignup || isRecovery;
    $('#authPassword').autocomplete = isSignup || isRecovery ? 'new-password' : 'current-password';
    $('#authPassword').placeholder = isRecovery ? 'At least 10 characters' : 'At least 10 characters';
    $('#authSubmit').textContent = isSignup ? 'Create account' : isRecovery ? 'Save new password' : 'Sign in';
    authMessage.textContent = supabaseConfigured ? '' : setupMessage;
  }

  function openAuth(nextMode = 'signin', message = '') {
    setMode(nextMode);
    authMessage.textContent = message || (supabaseConfigured ? '' : setupMessage);
    if (!authDialog.open) authDialog.showModal();
    if (!supabaseConfigured) $('#authSubmit').disabled = true;
    else $('#authSubmit').disabled = false;
    window.setTimeout(() => (nextMode === 'signup' ? $('#authDisplayName') : $('#authEmail')).focus(), 20);
  }

  async function openProfile() {
    if (!user) return openAuth();
    profileMessage.textContent = '';
    if (!supabaseConfigured) { profileMessage.textContent = setupMessage; return; }
    await loadProfile();
    if (!profileDialog.open) profileDialog.showModal();
  }

  function fillProfileForm(data) {
    $('#profileName').value = data.display_name || '';
    $('#profileHandle').value = data.handle || '';
    $('#profileBio').value = data.bio || '';
    $('#profileVisibility').value = data.visibility || 'private';
    $('#profileColor').value = ['violet', 'blue', 'sage', 'rose', 'amber'].includes(data.avatar_color) ? data.avatar_color : 'violet';
  }

  authTabs.forEach((tab) => tab.addEventListener('click', () => setMode(tab.dataset.authMode)));
  $('#closeAuth').addEventListener('click', () => authDialog.close());
  $('#closeProfile').addEventListener('click', () => profileDialog.close());
  authButton.addEventListener('click', () => openAuth('signin'));
  profileButton.addEventListener('click', () => { void openProfile(); });

  authForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!supabase) { authMessage.textContent = setupMessage; return; }
    const submit = $('#authSubmit');
    submit.disabled = true;
    authMessage.textContent = '';
    try {
      let result;
      if (mode === 'signup') {
        const displayName = $('#authDisplayName').value.trim();
        if (!displayName) throw new Error('Please add a display name.');
        result = await supabase.auth.signUp({
          email: $('#authEmail').value.trim().toLowerCase(),
          password: $('#authPassword').value,
          options: { data: { display_name: displayName }, emailRedirectTo: window.location.origin },
        });
        if (!result.error) authMessage.textContent = result.data.session ? 'Account created. Your profile is private by default.' : 'Account created. Check your email to verify it before signing in.';
      } else if (mode === 'recovery') {
        result = await supabase.auth.updateUser({ password: $('#authPassword').value });
        if (!result.error) {
          authDialog.close();
          openAuth('signin', 'Password updated. Sign in with your new password.');
        }
      } else {
        result = await supabase.auth.signInWithPassword({
          email: $('#authEmail').value.trim().toLowerCase(),
          password: $('#authPassword').value,
        });
        if (!result.error) authDialog.close();
      }
      if (result?.error) authMessage.textContent = safeMessage(result.error, 'Sign-in request could not be completed.');
    } catch (error) {
      authMessage.textContent = error instanceof Error && error.message.startsWith('Please add') ? error.message : safeMessage(error, 'Account request failed.');
    } finally {
      submit.disabled = false;
    }
  });

  $('#forgotPassword').addEventListener('click', async () => {
    if (!supabase) { authMessage.textContent = setupMessage; return; }
    const email = $('#authEmail').value.trim().toLowerCase();
    if (!email) { authMessage.textContent = 'Enter your email address first.'; $('#authEmail').focus(); return; }
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin });
    authMessage.textContent = error ? safeMessage(error, 'Could not send a reset email.') : 'If that address has an account, a reset link is on its way.';
  });

  $('#profileForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!supabase || !user) { profileMessage.textContent = setupMessage; return; }
    const handleValue = $('#profileHandle').value.trim().toLowerCase();
    if (handleValue && !/^[a-z0-9_]{3,24}$/.test(handleValue)) {
      profileMessage.textContent = 'Username must be 3–24 lowercase letters, numbers, or underscores.';
      return;
    }
    const saveButton = $('#profileForm button[type="submit"]');
    saveButton.disabled = true;
    profileMessage.textContent = '';
    const updates = {
      display_name: $('#profileName').value.trim(),
      handle: handleValue || null,
      bio: $('#profileBio').value.trim(),
      visibility: $('#profileVisibility').value,
      avatar_color: $('#profileColor').value,
      updated_at: new Date().toISOString(),
    };
    const { data, error } = await supabase.from('profiles').update(updates)
      .eq('id', user.id).select('id,handle,display_name,bio,visibility,avatar_color').single();
    if (error) profileMessage.textContent = safeMessage(error, 'Could not save your profile.');
    else {
      profile = data;
      fillProfileForm(data);
      setHeader();
      emit();
      profileMessage.textContent = 'Profile saved. Visibility changes are enforced by database policies.';
    }
    saveButton.disabled = false;
  });

  $('#signOutButton').addEventListener('click', async () => {
    if (!supabase) return;
    const { error } = await supabase.auth.signOut();
    if (error) { profileMessage.textContent = 'Could not sign out. Please try again.'; return; }
    profileDialog.close();
  });

  if (supabase) {
    supabase.auth.onAuthStateChange((event, session) => {
      publishSession(session?.user || null);
      if (event === 'PASSWORD_RECOVERY') window.setTimeout(() => openAuth('recovery'), 0);
    });
    window.setTimeout(async () => {
      const { data } = await supabase.auth.getSession();
      publishSession(data.session?.user || null);
    }, 0);
  } else {
    setHeader();
  }

  return {
    getUser: () => user,
    getProfile: () => profile,
    openAuth,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
  };
}
