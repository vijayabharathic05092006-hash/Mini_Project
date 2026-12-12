import { useEffect, useMemo, useState } from 'react';
import { io } from 'socket.io-client';
import LiveAlertBanner from './components/LiveAlertBanner.jsx';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000';
const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const URGENCY_LEVELS = ['Normal', 'Urgent', 'Critical'];

function formatResponder(responder, fallbackName, fallbackGroup, fallbackPhone) {
  if (responder && typeof responder === 'object') {
    const name = responder.name || fallbackName || 'Donor';
    const bg = responder.bloodGroup || fallbackGroup ? ` • ${responder.bloodGroup || fallbackGroup}` : '';
    const phone = responder.phone || fallbackPhone ? ` • ${responder.phone || fallbackPhone}` : '';
    return `${name}${bg}${phone}`;
  }
  if (typeof responder === 'string' && responder.trim()) {
    return `Donor (${responder.slice(-5)})`;
  }
  if (fallbackName) {
    return `${fallbackName}${fallbackGroup ? ` • ${fallbackGroup}` : ''}`;
  }
  return 'Awaiting Donor Response';
}

export default function App() {
  // Separate login portal selection: 'donor' | 'patient'
  const [loginPortal, setLoginPortal] = useState('donor');
  const [authMode, setAuthMode] = useState('login'); // 'login' | 'register'

  const [user, setUser] = useState(() => {
    try {
      const saved = localStorage.getItem('pulselink_user');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  const [token, setToken] = useState(() => localStorage.getItem('pulselink_token') || '');

  // Auth form fields
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [bloodGroup, setBloodGroup] = useState('A+');
  const [city, setCity] = useState('Chennai');
  const [phone, setPhone] = useState('');
  const [authLoading, setAuthLoading] = useState(false);

  // Donor profile & availability state
  const [donorBloodGroup, setDonorBloodGroup] = useState('A+');
  const [donorCity, setDonorCity] = useState('Chennai');
  const [donorPhone, setDonorPhone] = useState('');
  const [isAvailable, setIsAvailable] = useState(true);
  const [savingDonor, setSavingDonor] = useState(false);

  // Donor directory search state
  const [searchBloodGroup, setSearchBloodGroup] = useState('');
  const [searchCity, setSearchCity] = useState('');
  const [availableOnly, setAvailableOnly] = useState(true);
  const [donors, setDonors] = useState([]);
  const [loadingDonors, setLoadingDonors] = useState(false);

  // Blood requests & live alerts
  const [requests, setRequests] = useState([]);
  const [reqBloodGroup, setReqBloodGroup] = useState('O+');
  const [reqUnits, setReqUnits] = useState(1);
  const [reqUrgency, setReqUrgency] = useState('Urgent');
  const [reqHospital, setReqHospital] = useState('');
  const [reqCity, setReqCity] = useState('Chennai');
  const [reqNotes, setReqNotes] = useState('');
  const [postingRequest, setPostingRequest] = useState(false);
  const [respondingId, setRespondingId] = useState('');

  const [alerts, setAlerts] = useState([]);
  const [toast, setToast] = useState(null);

  const activeRole = user?.role || loginPortal;

  const notify = (message, isError = false) => {
    setToast({ id: Date.now() + Math.random(), message, isError });
  };

  const pushAlert = (message, { urgent = false, accepted = false } = {}) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setAlerts((prev) => [{ id, message, urgent, accepted }, ...prev].slice(0, 6));
  };

  const dismissAlert = (id) => {
    setAlerts((prev) => prev.filter((item) => item.id !== id));
  };

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    if (user) {
      setDonorBloodGroup(user.bloodGroup || 'A+');
      setDonorCity(user.city || 'Chennai');
      setDonorPhone(user.phone || '');
      setIsAvailable(user.isAvailable !== undefined ? Boolean(user.isAvailable) : true);
      if (user.city) setReqCity(user.city);
    }
  }, [user]);

  const fetchDonors = async (overrides = {}) => {
    setLoadingDonors(true);
    try {
      const bg = overrides.bloodGroup !== undefined ? overrides.bloodGroup : searchBloodGroup;
      const ct = overrides.city !== undefined ? overrides.city : searchCity;
      const avail = overrides.availableOnly !== undefined ? overrides.availableOnly : availableOnly;

      const params = new URLSearchParams();
      if (bg) params.set('bloodGroup', bg);
      if (ct && ct.trim()) params.set('city', ct.trim());
      params.set('availableOnly', String(avail));

      const res = await fetch(`${API_URL}/api/donors?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) {
        notify(data.message || 'Could not load donors', true);
        return;
      }
      const list = Array.isArray(data) ? data : data.donors || [];
      setDonors(list);
    } catch (err) {
      notify(`Donor search error: ${err.message}`, true);
    } finally {
      setLoadingDonors(false);
    }
  };

  const fetchRequests = async () => {
    try {
      const res = await fetch(`${API_URL}/api/requests`);
      const data = await res.json();
      if (!res.ok) {
        notify(data.message || 'Could not load requests', true);
        return;
      }
      const list = Array.isArray(data) ? data : data.requests || [];
      setRequests(list);
    } catch (err) {
      notify(`Failed to load requests: ${err.message}`, true);
    }
  };

  useEffect(() => {
    fetchDonors();
    fetchRequests();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Socket.io connection for urgent donor alerts & patient acceptance notifications
  useEffect(() => {
    const socket = io(API_URL, {
      transports: ['websocket', 'polling'],
    });

    const userId = user?._id || user?.id;
    socket.emit('join_role', { role: activeRole, userId });

    socket.on('new_blood_request', (payload) => {
      const incomingReq = payload?.request || payload;
      if (incomingReq?._id) {
        setRequests((prev) => {
          const exists = prev.some((r) => r._id === incomingReq._id);
          return exists
            ? prev.map((r) => (r._id === incomingReq._id ? incomingReq : r))
            : [incomingReq, ...prev];
        });
      }

      if (activeRole === 'donor') {
        const isUrgent =
          Boolean(payload?.isUrgent) ||
          ['Urgent', 'Critical'].includes(incomingReq?.urgency);
        const msg =
          payload?.message ||
          `${incomingReq?.urgency || 'Urgent'} request for ${incomingReq?.bloodGroup || ''} (${incomingReq?.units || 1} unit(s)) at ${incomingReq?.hospital || 'Hospital'}.`;
        pushAlert(msg, { urgent: isUrgent });
      }
    });

    socket.on('blood_request_response', (payload) => {
      const updatedReq = payload?.request || payload;
      if (updatedReq?._id) {
        setRequests((prev) =>
          prev.map((r) => (r._id === updatedReq._id ? updatedReq : r))
        );
      }

      const isAccepted = Boolean(payload?.accepted) || updatedReq?.status === 'Accepted';
      const responderName =
        payload?.responder?.name ||
        updatedReq?.responderName ||
        updatedReq?.acceptedBy?.name ||
        'A donor';

      const msg =
        payload?.message ||
        (isAccepted
          ? `${responderName} ACCEPTED your ${updatedReq?.bloodGroup || ''} blood request at ${updatedReq?.hospital || 'the hospital'}.`
          : `${responderName} declined your ${updatedReq?.bloodGroup || ''} blood request.`);

      if (activeRole === 'patient') {
        pushAlert(msg, { accepted: isAccepted });
      }
    });

    return () => {
      socket.disconnect();
    };
  }, [activeRole, user]);

  const handleAuthSubmit = async (e) => {
    e.preventDefault();
    setAuthLoading(true);
    try {
      const endpoint = authMode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const payload =
        authMode === 'register'
          ? {
              name: name.trim(),
              email: email.trim(),
              password,
              role: loginPortal,
              bloodGroup: loginPortal === 'donor' ? bloodGroup : undefined,
              city: city.trim(),
              phone: phone.trim(),
              isAvailable: loginPortal === 'donor' ? true : undefined,
            }
          : {
              email: email.trim(),
              password,
              role: loginPortal,
            };

      const res = await fetch(`${API_URL}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();

      if (!res.ok) {
        notify(data.message || 'Authentication failed', true);
        return;
      }

      const loggedUser = data.user || data;
      if (loggedUser?.role && loggedUser.role !== loginPortal) {
        notify(
          `This account is registered as a ${loggedUser.role}. Switch to the ${
            loggedUser.role === 'donor' ? 'Donor Login' : 'Patient Login'
          } portal.`,
          true
        );
        return;
      }

      const normalizedUser = { ...loggedUser, role: loggedUser?.role || loginPortal };
      const authToken = data.token || '';

      setUser(normalizedUser);
      setToken(authToken);
      localStorage.setItem('pulselink_user', JSON.stringify(normalizedUser));
      if (authToken) {
        localStorage.setItem('pulselink_token', authToken);
      }
      setPassword('');
      notify(
        `Signed in to ${loginPortal === 'donor' ? 'Donor' : 'Patient'} Portal as ${
          normalizedUser.name || normalizedUser.email
        }`
      );
      fetchDonors();
      fetchRequests();
    } catch (err) {
      notify(`Auth error: ${err.message}`, true);
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = () => {
    setUser(null);
    setToken('');
    localStorage.removeItem('pulselink_user');
    localStorage.removeItem('pulselink_token');
    notify('Logged out');
  };

  const handleSaveDonorAvailability = async (e) => {
    e.preventDefault();
    if (!token) {
      notify('Please log in as a donor first.', true);
      return;
    }
    setSavingDonor(true);
    try {
      const res = await fetch(`${API_URL}/api/donors/me`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          bloodGroup: donorBloodGroup,
          city: donorCity.trim(),
          phone: donorPhone.trim(),
          isAvailable,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        notify(data.message || 'Could not update donor availability', true);
        return;
      }
      const updated = { ...(data.user || data), role: 'donor' };
      setUser(updated);
      localStorage.setItem('pulselink_user', JSON.stringify(updated));
      notify('Donor availability saved');
      fetchDonors();
    } catch (err) {
      notify(`Save error: ${err.message}`, true);
    } finally {
      setSavingDonor(false);
    }
  };

  const handleCreateRequest = async (e) => {
    e.preventDefault();
    if (!token) {
      notify('Please log in as a patient first.', true);
      return;
    }
    setPostingRequest(true);
    try {
      const res = await fetch(`${API_URL}/api/requests`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          bloodGroup: reqBloodGroup,
          units: Number(reqUnits) || 1,
          urgency: reqUrgency,
          hospital: reqHospital.trim(),
          city: reqCity.trim(),
          notes: reqNotes.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        notify(data.message || 'Failed to post blood request', true);
        return;
      }
      const created = data.request || data;
      if (created?._id) {
        setRequests((prev) => [created, ...prev.filter((r) => r._id !== created._id)]);
      }
      setReqHospital('');
      setReqNotes('');
      notify(`${reqUrgency} blood request sent to donors`);
    } catch (err) {
      notify(`Request error: ${err.message}`, true);
    } finally {
      setPostingRequest(false);
    }
  };

  const handleRespondToRequest = async (requestId, action) => {
    if (!token) {
      notify('Please log in as a donor first.', true);
      return;
    }
    setRespondingId(requestId);
    try {
      const res = await fetch(`${API_URL}/api/requests/${requestId}/respond`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action }),
      });
      const data = await res.json();
      if (!res.ok) {
        notify(data.message || 'Could not update request response', true);
        return;
      }
      const updated = data.request || data;
      if (updated?._id) {
        setRequests((prev) =>
          prev.map((r) => (r._id === updated._id ? updated : r))
        );
      }
      notify(
        action === 'accept'
          ? 'Request accepted — patient notified in real time'
          : 'Response recorded'
      );
    } catch (err) {
      notify(`Response error: ${err.message}`, true);
    } finally {
      setRespondingId('');
    }
  };

  const visibleRequests = useMemo(() => {
    if (!user || activeRole === 'donor') return requests;
    const currentUserId = String(user._id || user.id || '');
    const mine = requests.filter((r) => {
      const ownerId = String(r.patientId?._id || r.patientId || '');
      return currentUserId && ownerId === currentUserId;
    });
    return mine.length > 0 ? mine : requests;
  }, [requests, user, activeRole]);

  return (
    <div className="app-shell">
      <header className="topbar">
        <div>
          <h1 className="brand-title">PulseLink</h1>
          <p className="brand-subtitle">
            Real-Time Donor &amp; Patient Blood Request Network
          </p>
        </div>

        <div className="portal-switcher" role="tablist" aria-label="Portal Selection">
          <button
            type="button"
            className={`portal-tab ${loginPortal === 'donor' ? 'active donor-tab' : ''}`}
            onClick={() => {
              setLoginPortal('donor');
              if (user && user.role && user.role !== 'donor') {
                setUser(null);
                setToken('');
                localStorage.removeItem('pulselink_user');
                localStorage.removeItem('pulselink_token');
              }
            }}
          >
            Donor Login Portal
          </button>
          <button
            type="button"
            className={`portal-tab ${loginPortal === 'patient' ? 'active patient-tab' : ''}`}
            onClick={() => {
              setLoginPortal('patient');
              if (user && user.role && user.role !== 'patient') {
                setUser(null);
                setToken('');
                localStorage.removeItem('pulselink_user');
                localStorage.removeItem('pulselink_token');
              }
            }}
          >
            Patient Login Portal
          </button>
        </div>
      </header>

      {toast && (
        <div className={`toast-banner ${toast.isError ? 'toast-error' : 'toast-ok'}`}>
          {toast.message}
        </div>
      )}

      <LiveAlertBanner alerts={alerts} onDismiss={dismissAlert} />

      {!user ? (
        <section className="auth-container">
          <div className={`auth-card portal-${loginPortal}`}>
            <div className="portal-badge">
              {loginPortal === 'donor' ? 'DONOR PORTAL' : 'PATIENT PORTAL'}
            </div>
            <h2>
              {loginPortal === 'donor'
                ? authMode === 'login'
                  ? 'Donor Sign In'
                  : 'Register as a Donor'
                : authMode === 'login'
                ? 'Patient Sign In'
                : 'Register as a Patient'}
            </h2>
            <p className="muted-text">
              {loginPortal === 'donor'
                ? 'Receive urgent blood request alerts and accept requests in real time.'
                : 'Post urgent blood requests and get instant confirmation when a donor accepts.'}
            </p>

            <div className="mode-toggle">
              <button
                type="button"
                className={authMode === 'login' ? 'active' : ''}
                onClick={() => setAuthMode('login')}
              >
                Login
              </button>
              <button
                type="button"
                className={authMode === 'register' ? 'active' : ''}
                onClick={() => setAuthMode('register')}
              >
                Create Account
              </button>
            </div>

            <form onSubmit={handleAuthSubmit} className="stack-form">
              {authMode === 'register' && (
                <label className="field">
                  <span>Full Name</span>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={loginPortal === 'donor' ? 'Donor Name' : 'Patient Name'}
                    required
                  />
                </label>
              )}

              <label className="field">
                <span>Email Address</span>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  required
                />
              </label>

              <label className="field">
                <span>Password</span>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  required
                />
              </label>

              {authMode === 'register' && (
                <>
                  {loginPortal === 'donor' && (
                    <label className="field">
                      <span>Blood Group</span>
                      <select
                        value={bloodGroup}
                        onChange={(e) => setBloodGroup(e.target.value)}
                      >
                        {BLOOD_GROUPS.map((bg) => (
                          <option key={bg} value={bg}>
                            {bg}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}

                  <div className="two-col">
                    <label className="field">
                      <span>City</span>
                      <input
                        type="text"
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        placeholder="Chennai"
                        required
                      />
                    </label>
                    <label className="field">
                      <span>Phone</span>
                      <input
                        type="tel"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="+91 98765 43210"
                      />
                    </label>
                  </div>
                </>
              )}

              <button type="submit" className="primary-btn" disabled={authLoading}>
                {authLoading
                  ? 'Please wait...'
                  : authMode === 'login'
                  ? `Enter ${loginPortal === 'donor' ? 'Donor' : 'Patient'} Portal`
                  : `Register ${loginPortal === 'donor' ? 'Donor' : 'Patient'}`}
              </button>
            </form>
          </div>
        </section>
      ) : (
        <main className="dashboard-grid">
          {/* Active Session Banner */}
          <section className="card session-card full-span">
            <div>
              <span className={`role-pill role-${activeRole}`}>
                {activeRole === 'donor' ? 'Donor Account' : 'Patient Account'}
              </span>
              <h2>Welcome, {user.name || user.email}</h2>
              <p className="muted-text">
                {activeRole === 'donor'
                  ? 'Listening for Urgent & Critical blood requests. Click Accept & Donate to notify the patient immediately.'
                  : 'Post blood requests below. You will receive an immediate alert and status update once a donor accepts.'}
              </p>
            </div>
            <button type="button" className="secondary-btn" onClick={handleLogout}>
              Logout
            </button>
          </section>

          {/* DONOR PORTAL CONTROLS */}
          {activeRole === 'donor' && (
            <section className="card">
              <h3>Donor: Availability &amp; Contact</h3>
              <form onSubmit={handleSaveDonorAvailability} className="stack-form">
                <div className="two-col">
                  <label className="field">
                    <span>Blood Group</span>
                    <select
                      value={donorBloodGroup}
                      onChange={(e) => setDonorBloodGroup(e.target.value)}
                    >
                      {BLOOD_GROUPS.map((bg) => (
                        <option key={bg} value={bg}>
                          {bg}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    <span>City</span>
                    <input
                      type="text"
                      value={donorCity}
                      onChange={(e) => setDonorCity(e.target.value)}
                      placeholder="Chennai"
                    />
                  </label>
                </div>

                <label className="field">
                  <span>Phone Number</span>
                  <input
                    type="tel"
                    value={donorPhone}
                    onChange={(e) => setDonorPhone(e.target.value)}
                    placeholder="+91 98765 43210"
                  />
                </label>

                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={isAvailable}
                    onChange={(e) => setIsAvailable(e.target.checked)}
                  />
                  <span>Available to receive urgent requests &amp; donate</span>
                </label>

                <button type="submit" className="primary-btn" disabled={savingDonor}>
                  {savingDonor ? 'Saving...' : 'Save Donor Availability'}
                </button>
              </form>
            </section>
          )}

          {/* PATIENT PORTAL CONTROLS */}
          {activeRole === 'patient' && (
            <section className="card">
              <h3>Patient: Post Blood Request</h3>
              <form onSubmit={handleCreateRequest} className="stack-form">
                <div className="three-col">
                  <label className="field">
                    <span>Blood Group</span>
                    <select
                      value={reqBloodGroup}
                      onChange={(e) => setReqBloodGroup(e.target.value)}
                    >
                      {BLOOD_GROUPS.map((bg) => (
                        <option key={bg} value={bg}>
                          {bg}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="field">
                    <span>Units</span>
                    <input
                      type="number"
                      min="1"
                      max="20"
                      value={reqUnits}
                      onChange={(e) => setReqUnits(e.target.value)}
                      required
                    />
                  </label>

                  <label className="field">
                    <span>Urgency</span>
                    <select
                      value={reqUrgency}
                      onChange={(e) => setReqUrgency(e.target.value)}
                    >
                      {URGENCY_LEVELS.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className="two-col">
                  <label className="field">
                    <span>Hospital</span>
                    <input
                      type="text"
                      value={reqHospital}
                      onChange={(e) => setReqHospital(e.target.value)}
                      placeholder="Apollo Hospital"
                      required
                    />
                  </label>
                  <label className="field">
                    <span>City</span>
                    <input
                      type="text"
                      value={reqCity}
                      onChange={(e) => setReqCity(e.target.value)}
                      placeholder="Chennai"
                      required
                    />
                  </label>
                </div>

                <label className="field">
                  <span>Notes (Optional)</span>
                  <input
                    type="text"
                    value={reqNotes}
                    onChange={(e) => setReqNotes(e.target.value)}
                    placeholder="Ward number or contact instructions"
                  />
                </label>

                <button type="submit" className="primary-btn urgent-btn" disabled={postingRequest}>
                  {postingRequest ? 'Sending Alert...' : 'Send Blood Request Alert'}
                </button>
              </form>
            </section>
          )}

          {/* LIVE REQUESTS FEED (Acceptance Status Visible to Both) */}
          <section className="card">
            <div className="card-header-row">
              <h3>
                {activeRole === 'patient'
                  ? 'Your Requests & Donor Acceptance Status'
                  : 'Live Blood Requests'}
              </h3>
              <button type="button" className="ghost-btn" onClick={fetchRequests}>
                Refresh
              </button>
            </div>

            {visibleRequests.length === 0 ? (
              <p className="muted-text">No blood requests yet.</p>
            ) : (
              <div className="list-stack">
                {visibleRequests.map((item) => {
                  const status = item.status || 'Pending';
                  const isAccepted = status === 'Accepted';
                  const isUrgent = ['Urgent', 'Critical'].includes(item.urgency);

                  return (
                    <div
                      key={item._id}
                      className={`request-item ${isAccepted ? 'req-accepted' : ''}`}
                    >
                      <div className="req-top">
                        <div>
                          <strong>
                            {item.bloodGroup} • {item.units || 1} unit(s)
                          </strong>
                          <span className={`badge urgency-${(item.urgency || 'normal').toLowerCase()}`}>
                            {item.urgency || 'Normal'}
                          </span>
                        </div>
                        <span className={`status-pill ${isAccepted ? 'status-accepted' : 'status-pending'}`}>
                          {status}
                        </span>
                      </div>

                      <p className="req-meta">
                        {item.hospital} • {item.city}
                      </p>
                      {item.notes && <p className="req-notes">{item.notes}</p>}

                      <div className="acceptance-box">
                        <strong>Donor Acceptance: </strong>
                        <span>
                          {isAccepted
                            ? `Accepted by ${formatResponder(
                                item.acceptedBy,
                                item.responderName,
                                item.responderBloodGroup,
                                item.responderPhone
                              )}`
                            : status === 'Declined'
                            ? 'Declined by donor — still awaiting an accepting donor'
                            : 'Not accepted yet — waiting for a donor to accept'}
                        </span>
                      </div>

                      {activeRole === 'donor' && !isAccepted && (
                        <div className="req-actions">
                          <button
                            type="button"
                            className="accept-btn"
                            disabled={respondingId === item._id}
                            onClick={() => handleRespondToRequest(item._id, 'accept')}
                          >
                            {respondingId === item._id ? 'Accepting...' : 'Accept & Donate'}
                          </button>
                          <button
                            type="button"
                            className="secondary-btn"
                            disabled={respondingId === item._id}
                            onClick={() => handleRespondToRequest(item._id, 'decline')}
                          >
                            Decline
                          </button>
                        </div>
                      )}

                      {activeRole === 'donor' && isUrgent && !isAccepted && (
                        <small className="urgent-hint">Urgent request — patient waiting</small>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* DONOR DIRECTORY */}
          <section className="card full-span">
            <div className="card-header-row">
              <h3>Available Donors Directory</h3>
              <button
                type="button"
                className="primary-btn compact-btn"
                onClick={() => fetchDonors()}
                disabled={loadingDonors}
              >
                {loadingDonors ? 'Searching...' : 'Search Donors'}
              </button>
            </div>

            <div className="filter-bar">
              <select
                value={searchBloodGroup}
                onChange={(e) => setSearchBloodGroup(e.target.value)}
                aria-label="Filter by blood group"
              >
                <option value="">All Blood Groups</option>
                {BLOOD_GROUPS.map((bg) => (
                  <option key={bg} value={bg}>
                    {bg}
                  </option>
                ))}
              </select>

              <input
                type="text"
                value={searchCity}
                onChange={(e) => setSearchCity(e.target.value)}
                placeholder="Filter by city (e.g. Chennai)"
              />

              <label className="checkbox-row inline-check">
                <input
                  type="checkbox"
                  checked={availableOnly}
                  onChange={(e) => setAvailableOnly(e.target.checked)}
                />
                <span>Available only</span>
              </label>
            </div>

            {donors.length === 0 ? (
              <p className="muted-text">No matching donors found.</p>
            ) : (
              <div className="donor-grid">
                {donors.map((d) => (
                  <div key={d._id || d.email} className="donor-tile">
                    <div className="donor-tile-top">
                      <strong>{d.name || 'Donor'}</strong>
                      <span className="bg-chip">{d.bloodGroup || 'N/A'}</span>
                    </div>
                    <p className="req-meta">
                      {d.city || 'City not set'} {d.phone ? `• ${d.phone}` : ''}
                    </p>
                    <span className={`avail-tag ${d.isAvailable ? 'avail-yes' : 'avail-no'}`}>
                      {d.isAvailable ? 'Available' : 'Unavailable'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </main>
      )}
    </div>
  );
}