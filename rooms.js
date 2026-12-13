import { setupMessage, supabaseConfigured } from './supabase-client.js';

const $ = (selector) => document.querySelector(selector);
const setText = (element, value) => { element.textContent = value || ''; };

function mapRoomError(error) {
  const message = String(error?.message || '');
  if (/invite is invalid|expired/i.test(message)) return 'That invite is invalid, revoked, or expired.';
  if (/already belong/i.test(message)) return 'You are already a member of that room.';
  if (/already awaiting approval/i.test(message)) return 'Your request is already waiting for the host.';
  if (/not allowed/i.test(message)) return 'You do not have permission to do that.';
  if (/authentication required/i.test(message)) return 'Sign in first, then try again.';
  if (/duplicate key/i.test(message)) return 'That room or username is already in use.';
  return 'That room action could not be completed. Check your connection and try again.';
}

function captureInviteFromUrl() {
  try {
    const url = new URL(window.location.href);
    const token = url.searchParams.get('invite');
    if (!token) return;
    if (/^[0-9a-fA-F]{64}$/.test(token)) sessionStorage.setItem('studyspace-pending-invite', token);
    url.searchParams.delete('invite');
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
  } catch { /* URL and session storage are optional */ }
}

export function initRooms(supabase, accounts) {
  const dialog = $('#roomsDialog');
  const roomList = $('#roomList');
  const roomDetail = $('#roomDetail');
  const roomStatus = $('#roomStatus');
  let rooms = [];
  let memberships = [];
  let activeRoom = null;
  let loading = false;
  let inviteConsumed = false;
  captureInviteFromUrl();

  function showSetupMessage() {
    setText(roomStatus, setupMessage);
  }

  function drawRoomList() {
    roomList.replaceChildren();
    const user = accounts.getUser();
    if (!user) {
      const empty = document.createElement('div');
      empty.className = 'room-empty';
      empty.textContent = 'Sign in to create or join private study rooms.';
      roomList.append(empty);
      return;
    }
    const approved = rooms.filter((room) => memberships.some((membership) => membership.room_id === room.id && membership.status === 'approved'));
    const pending = memberships.filter((membership) => membership.status === 'pending');
    if (!approved.length && !pending.length) {
      const empty = document.createElement('div');
      empty.className = 'room-empty';
      empty.textContent = 'No rooms yet. Create one or request access with a private invite.';
      roomList.append(empty);
      return;
    }
    approved.forEach((room) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'room-card';
      button.dataset.roomId = room.id;
      const mark = document.createElement('span'); mark.className = 'room-mark'; mark.textContent = '⌂';
      const copy = document.createElement('span'); copy.className = 'room-card-copy';
      const title = document.createElement('strong'); title.textContent = room.name;
      const sub = document.createElement('small');
      const isOwner = room.created_by === user.id;
      sub.textContent = `${isOwner ? 'Host' : 'Member'} · ${room.description || 'Private study room'}`;
      copy.append(title, sub); button.append(mark, copy); roomList.append(button);
    });
    pending.forEach((membership) => {
      const item = document.createElement('div'); item.className = 'room-card room-pending-card';
      const mark = document.createElement('span'); mark.className = 'room-mark'; mark.textContent = '…';
      const copy = document.createElement('span'); copy.className = 'room-card-copy';
      const title = document.createElement('strong'); title.textContent = 'Request awaiting approval';
      const sub = document.createElement('small'); sub.textContent = `Private room · ${membership.room_id.slice(0, 8)}`;
      copy.append(title, sub); item.append(mark, copy); roomList.append(item);
    });
  }

  async function refreshRooms() {
    const user = accounts.getUser();
    if (!supabaseConfigured || !supabase) {
      rooms = []; memberships = []; drawRoomList(); showSetupMessage(); return;
    }
    if (!user || loading) { rooms = []; memberships = []; drawRoomList(); return; }
    loading = true;
    try {
      const { data: membershipRows, error: membershipError } = await supabase.from('room_members')
        .select('room_id,user_id,role,status,requester_name')
        .eq('user_id', user.id).in('status', ['approved', 'pending']);
      if (membershipError) throw membershipError;
      memberships = membershipRows || [];
      const approvedIds = memberships.filter((row) => row.status === 'approved').map((row) => row.room_id);
      if (approvedIds.length) {
        const { data, error } = await supabase.from('rooms')
          .select('id,name,description,created_by,created_at')
          .in('id', approvedIds).order('created_at', { ascending: false });
        if (error) throw error;
        rooms = data || [];
      } else rooms = [];
      drawRoomList();
      if (activeRoom && !rooms.some((room) => room.id === activeRoom.id)) {
        activeRoom = null; roomDetail.hidden = true;
      }
      if (activeRoom) await loadRoomDetails(activeRoom.id);
      setText(roomStatus, '');
    } catch (error) {
      rooms = []; memberships = []; drawRoomList(); setText(roomStatus, mapRoomError(error));
    } finally {
      loading = false;
    }
  }

  async function loadRoomDetails(roomId) {
    const user = accounts.getUser();
    const room = rooms.find((item) => item.id === roomId);
    if (!user || !room || !supabase) return;
    activeRoom = room;
    roomDetail.hidden = false;
    setText($('#selectedRoomName'), room.name);
    setText($('#selectedRoomDescription'), room.description || 'A private room for focused study.');
    const owner = room.created_by === user.id;
    $('#roomInviteTools').hidden = !owner;
    $('#pendingRequestsSection').hidden = !owner;
    $('#roomExitButton').textContent = owner ? 'Delete room' : 'Leave room';
    $('#roomExitButton').dataset.owner = String(owner);
    $('#inviteLinkResult').hidden = true;

    const { data: memberRows, error: membersError } = await supabase.from('room_members')
      .select('user_id,role,status,requester_name').eq('room_id', roomId).eq('status', 'approved');
    if (membersError) { setText(roomStatus, mapRoomError(membersError)); return; }
    const memberIds = (memberRows || []).map((row) => row.user_id);
    let profiles = [];
    if (memberIds.length) {
      const result = await supabase.from('profiles').select('id,handle,display_name,avatar_color').in('id', memberIds);
      if (!result.error) profiles = result.data || [];
    }
    const profileById = new Map(profiles.map((profile) => [profile.id, profile]));
    const people = $('#roomPeopleList'); people.replaceChildren();
    (memberRows || []).forEach((member) => {
      const profile = profileById.get(member.user_id);
      const row = document.createElement('li'); row.className = 'room-person';
      const avatar = document.createElement('span'); avatar.className = `person-avatar profile-accent-${safeAccent(profile?.avatar_color)}`;
      const name = profile?.display_name || member.requester_name || 'Room member';
      avatar.textContent = [...name][0]?.toUpperCase() || 'S';
      const label = document.createElement('span'); label.className = 'room-person-name';
      label.textContent = profile?.handle ? `${name} · @${profile.handle}` : name;
      const role = document.createElement('span'); role.className = 'room-role'; role.textContent = member.role === 'owner' ? 'HOST' : 'MEMBER';
      row.append(avatar, label, role); people.append(row);
    });
    if (!memberRows?.length) appendEmpty(people, 'No approved members yet.');

    const requestList = $('#roomRequestList'); requestList.replaceChildren();
    if (owner) {
      const { data: requests, error: requestError } = await supabase.from('room_members')
        .select('user_id,requester_name,created_at')
        .eq('room_id', roomId).eq('status', 'pending').order('created_at', { ascending: true });
      if (requestError) { setText(roomStatus, mapRoomError(requestError)); return; }
      (requests || []).forEach((request) => {
        const item = document.createElement('li'); item.className = 'room-request';
        const copy = document.createElement('span'); copy.className = 'room-request-copy';
        const name = document.createElement('strong'); name.textContent = request.requester_name || 'Student';
        const note = document.createElement('small'); note.textContent = 'Requested to join';
        copy.append(name, note);
        const approve = document.createElement('button'); approve.type = 'button'; approve.className = 'request-action approve'; approve.textContent = 'Approve'; approve.dataset.action = 'approve'; approve.dataset.userId = request.user_id;
        const reject = document.createElement('button'); reject.type = 'button'; reject.className = 'request-action reject'; reject.textContent = 'Decline'; reject.dataset.action = 'reject'; reject.dataset.userId = request.user_id;
        item.append(copy, approve, reject); requestList.append(item);
      });
      if (!requests?.length) appendEmpty(requestList, 'No requests waiting.');
    }
  }

  function safeAccent(color) {
    return ['violet', 'blue', 'sage', 'rose', 'amber'].includes(color) ? color : 'violet';
  }
  function appendEmpty(list, text) {
    const item = document.createElement('li'); item.className = 'room-detail-empty'; item.textContent = text; list.append(item);
  }

  async function openRooms() {
    if (!dialog.open) dialog.showModal();
    if (!supabaseConfigured || !supabase) { showSetupMessage(); return; }
    if (!accounts.getUser()) {
      setText(roomStatus, 'Sign in to create rooms, request access, and manage your memberships.');
      accounts.openAuth('signin');
      return;
    }
    await refreshRooms();
    await consumePendingInvite();
  }

  async function createRoom(event) {
    event.preventDefault();
    if (!supabaseConfigured || !supabase) { showSetupMessage(); return; }
    if (!accounts.getUser()) { setText(roomStatus, 'Sign in before creating a private room.'); accounts.openAuth('signin'); return; }
    const button = $('#createRoomForm button[type="submit"]'); button.disabled = true;
    setText(roomStatus, 'Creating your private room…');
    const { data, error } = await supabase.rpc('create_private_room', {
      p_name: $('#roomName').value.trim(), p_description: $('#roomDescription').value.trim(),
    });
    button.disabled = false;
    if (error) { setText(roomStatus, mapRoomError(error)); return; }
    $('#createRoomForm').reset();
    await refreshRooms();
    setText(roomStatus, 'Private room created. Invite people and approve each request.');
    await loadRoomDetails(data);
  }

  function extractToken(value) {
    const trimmed = value.trim();
    try {
      const url = new URL(trimmed);
      return url.searchParams.get('invite') || '';
    } catch {
      return trimmed;
    }
  }

  async function requestAccess(token) {
    const cleanToken = extractToken(token);
    if (!/^[0-9a-fA-F]{64}$/.test(cleanToken)) {
      setText(roomStatus, 'Paste a full invite link or its 64-character invite code.');
      return false;
    }
    const { data, error } = await supabase.rpc('request_room_access', { p_invite_token: cleanToken });
    if (error) { setText(roomStatus, mapRoomError(error)); return false; }
    setText(roomStatus, data === 'pending' ? 'Request sent. The room host must approve you before you can see the room.' : 'Request submitted.');
    await refreshRooms();
    return true;
  }

  $('#createRoomForm').addEventListener('submit', (event) => { void createRoom(event); });
  $('#joinRoomForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!supabaseConfigured || !supabase) { showSetupMessage(); return; }
    if (!accounts.getUser()) { accounts.openAuth('signin'); return; }
    const success = await requestAccess($('#roomInviteInput').value);
    if (success) $('#roomInviteInput').value = '';
  });

  roomList.addEventListener('click', (event) => {
    const button = event.target.closest('[data-room-id]');
    if (!button) return;
    const room = rooms.find((candidate) => candidate.id === button.dataset.roomId);
    if (room) { void loadRoomDetails(room.id); roomDetail.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
  });

  $('#createInviteButton').addEventListener('click', async () => {
    if (!activeRoom || !supabase) return;
    const { data: token, error } = await supabase.rpc('create_room_invite', { p_room_id: activeRoom.id });
    if (error) { setText(roomStatus, mapRoomError(error)); return; }
    const url = new URL(window.location.href);
    url.search = '';
    url.hash = '';
    url.searchParams.set('invite', token);
    $('#inviteLinkValue').value = url.toString();
    $('#inviteLinkResult').hidden = false;
    setText(roomStatus, 'Invite created. It expires in seven days; requests still need host approval.');
  });
  $('#copyInviteButton').addEventListener('click', async () => {
    const input = $('#inviteLinkValue');
    try {
      await navigator.clipboard.writeText(input.value);
      setText(roomStatus, 'Invite link copied. Treat it like a private key.');
    } catch {
      input.focus(); input.select();
      setText(roomStatus, 'Copy is unavailable here. Select the invite link and copy it manually.');
    }
  });
  $('#revokeInviteButton').addEventListener('click', async () => {
    if (!activeRoom || !supabase) return;
    const { error } = await supabase.rpc('revoke_room_invite', { p_room_id: activeRoom.id });
    if (error) { setText(roomStatus, mapRoomError(error)); return; }
    $('#inviteLinkResult').hidden = true;
    setText(roomStatus, 'Active invite links revoked.');
  });

  $('#roomRequestList').addEventListener('click', async (event) => {
    const button = event.target.closest('[data-action][data-user-id]');
    if (!button || !activeRoom || !supabase) return;
    button.disabled = true;
    const decision = button.dataset.action === 'approve' ? 'approved' : 'rejected';
    const { error } = await supabase.rpc('review_room_request', {
      p_room_id: activeRoom.id, p_user_id: button.dataset.userId, p_decision: decision,
    });
    if (error) { button.disabled = false; setText(roomStatus, mapRoomError(error)); return; }
    setText(roomStatus, decision === 'approved' ? 'Member approved.' : 'Request declined.');
    await loadRoomDetails(activeRoom.id);
    await refreshRooms();
  });

  $('#roomExitButton').addEventListener('click', async () => {
    if (!activeRoom || !supabase) return;
    const isOwner = $('#roomExitButton').dataset.owner === 'true';
    const confirmed = window.confirm(isOwner ? 'Delete this room and revoke its invites? This cannot be undone.' : 'Leave this private room?');
    if (!confirmed) return;
    const rpc = isOwner ? 'delete_private_room' : 'leave_private_room';
    const { error } = await supabase.rpc(rpc, { p_room_id: activeRoom.id });
    if (error) { setText(roomStatus, mapRoomError(error)); return; }
    activeRoom = null; roomDetail.hidden = true;
    setText(roomStatus, isOwner ? 'Room deleted.' : 'You left the room.');
    await refreshRooms();
  });

  $('#closeRoomDetail').addEventListener('click', () => { roomDetail.hidden = true; activeRoom = null; });
  $('#closeRooms').addEventListener('click', () => dialog.close());
  $('#roomsButton').addEventListener('click', () => { void openRooms(); });
  accounts.subscribe(() => {
    if (dialog.open) { void refreshRooms(); void consumePendingInvite(); }
  });

  async function consumePendingInvite() {
    if (inviteConsumed || !accounts.getUser() || !supabase) return;
    let token = '';
    try { token = sessionStorage.getItem('studyspace-pending-invite') || ''; } catch { return; }
    if (!token) return;
    inviteConsumed = true;
    try { sessionStorage.removeItem('studyspace-pending-invite'); } catch { /* optional storage */ }
    await requestAccess(token);
    if (!dialog.open) dialog.showModal();
  }

  if (!supabaseConfigured) showSetupMessage();
  drawRoomList();
  return { open: openRooms, refresh: refreshRooms };
}
