export default function LiveAlertBanner({ alerts, onDismiss }) {
  if (!alerts || alerts.length === 0) return null;

  return (
    <div className="alert-stack" role="region" aria-label="Live Alerts">
      {alerts.map((alert) => (
        <div
          key={alert.id}
          className={`alert-banner ${
            alert.urgent ? 'alert-urgent' : alert.accepted ? 'alert-accepted' : 'alert-info'
          }`}
        >
          <div className="alert-content">
            <span className="alert-badge">
              {alert.urgent
                ? 'URGENT BLOOD ALERT'
                : alert.accepted
                ? 'DONOR ACCEPTED'
                : 'LIVE UPDATE'}
            </span>
            <p className="alert-text">{alert.message}</p>
          </div>
          <button
            type="button"
            className="alert-close"
            onClick={() => onDismiss(alert.id)}
            aria-label="Dismiss alert"
          >
            ✕
          </button>
        </div>
      ))}
    </div>
  );
}