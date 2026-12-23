import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FitUploadForm } from '../src/components/FitUploadForm';
import { ImportBatchUploader } from '../src/features/import/ImportBatchUploader';

const STORAGE_MESSAGE =
  "This would go over this Server's storage limit of 10 GB for each athlete. Delete Activities you no longer need to make room, or ask the Server's Operator to raise the limit. Everything you have already stored is unchanged.";
const UPLOAD_MESSAGE =
  "This would go over this Server's limit of 2,000 uploaded files a day for each athlete. You can upload 40 more now, or try again in 5 hours. Nothing was imported, and what you have already stored is unchanged.";

function stubRefusal(status: number, kind: string, message: string) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ kind, message }, { status })),
  );
}

const fitFile = () => new File(['fit'], 'morning.fit');

describe('an upload over a quota', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shows the storage limit and what to do on a single upload', async () => {
    stubRefusal(403, 'STORAGE_QUOTA_EXCEEDED', STORAGE_MESSAGE);
    const user = userEvent.setup();
    const onUploaded = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <FitUploadForm userId={1} onUploaded={onUploaded} />
      </QueryClientProvider>,
    );

    await user.upload(screen.getByLabelText('Activity .fit file'), fitFile());
    await user.click(screen.getByRole('button', { name: 'Upload' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(STORAGE_MESSAGE);
    expect(onUploaded).not.toHaveBeenCalled();
  });

  it('shows the daily limit on a bulk import and keeps the selection to retry', async () => {
    stubRefusal(429, 'UPLOAD_QUOTA_EXCEEDED', UPLOAD_MESSAGE);
    const user = userEvent.setup();
    const onSubmitted = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ImportBatchUploader onSubmitted={onSubmitted} />
      </QueryClientProvider>,
    );

    await user.upload(screen.getByLabelText('Choose .fit or .zip files'), fitFile());
    await user.click(screen.getByRole('button', { name: 'Start import' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(UPLOAD_MESSAGE);
    expect(screen.getByText('morning.fit')).toBeInTheDocument();
    expect(onSubmitted).not.toHaveBeenCalled();
  });
});
