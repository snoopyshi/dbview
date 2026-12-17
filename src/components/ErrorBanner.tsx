import { connectTimeoutSummary, isConnectTimeout } from "../connectError";

type ErrorBannerProps = {
  message: string;
  className?: string;
};

export function ErrorBanner({ message, className = "app-banner" }: ErrorBannerProps) {
  if (!isConnectTimeout(message)) {
    return <div className={className}>{message}</div>;
  }

  return (
    <div className={`${className} error-banner-expandable`}>
      <div className="error-banner-summary">{connectTimeoutSummary()}</div>
      <details className="error-banner-details">
        <summary>详情</summary>
        <pre className="error-banner-raw">{message}</pre>
      </details>
    </div>
  );
}
