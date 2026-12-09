import React from 'react';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import fetchMock from 'fetch-mock';
import { renderWithRedux } from '@@spec-helpers/mountForm';

import FirmwareUpdateFormProvider from '../../components/firmware-update-form-provider';

describe('FirmwareUpdateFormProvider', () => {
  const recordId = '1';
  const serversUrl = `/api/physical_servers?attributes=id,name,hardware.firmwares&expand=resources&filter[]=ems_id=${recordId}`;
  const postUrl = '/api/physical_servers/';

  let dispatchSpy;
  let originalRecord;

  const renderForm = () => renderWithRedux(<FirmwareUpdateFormProvider />);

  // addClicked closes over the form values, so the latest FormButtons.init call must be used.
  const submitForm = async() => {
    await waitFor(() => {
      const initCalls = dispatchSpy.mock.calls.filter(([action]) => action.type === 'FormButtons.init');
      initCalls[initCalls.length - 1][0].payload.addClicked();
    });
  };

  const lastDispatchPayload = (type) => {
    const calls = dispatchSpy.mock.calls.filter(([action]) => action.type === type);
    return calls[calls.length - 1][0].payload;
  };

  beforeAll(() => {
    fetchMock.mockGlobal();
  });

  beforeEach(() => {
    originalRecord = ManageIQ.record;
    ManageIQ.record = { recordId };
    dispatchSpy = jest.spyOn(ManageIQ.redux.store, 'dispatch');

    // The component re-fetches the servers whenever the form values change, so the route must be reusable.
    fetchMock.get(serversUrl, {
      resources: [
        { id: '1', name: 'server-1', hardware: { firmwares: [{ name: 'fw-a' }, { name: 'fw-b' }] } },
        { id: '2', name: 'server-2', hardware: { firmwares: [{ name: 'fw-c' }] } },
      ],
    });
  });

  afterEach(() => {
    ManageIQ.record = originalRecord;
    dispatchSpy.mockRestore();
    fetchMock.removeRoutes();
    fetchMock.callHistory.clear();
  });

  it('initializes the form buttons', async() => {
    renderForm();
    await screen.findByText('Physical Servers');

    expect(dispatchSpy).toHaveBeenCalledWith({
      type: 'FormButtons.init',
      payload: expect.objectContaining({ newRecord: true, pristine: true, addClicked: expect.any(Function) }),
    });
    expect(dispatchSpy).toHaveBeenCalledWith({ type: 'FormButtons.customLabel', payload: 'Apply' });
    expect(fetchMock.callHistory.called(serversUrl)).toBe(true);
  });

  it('renders the servers and the firmwares of the first server', async() => {
    renderForm();

    expect(await screen.findByRole('checkbox', { name: 'fw-a' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'fw-b' })).toBeInTheDocument();
    expect(screen.getAllByText('server-1').length).toBeGreaterThan(0);
    expect(screen.getByText('server-2')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'fw-c' })).not.toBeInTheDocument();
  });

  it('shows the firmwares of the clicked server', async() => {
    const user = userEvent.setup();
    renderForm();
    await screen.findByRole('checkbox', { name: 'fw-a' });

    await user.click(screen.getByText('server-2'));

    expect(await screen.findByRole('checkbox', { name: 'fw-c' })).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'fw-a' })).not.toBeInTheDocument();
  });

  it('is not saveable until a firmware is selected', async() => {
    const user = userEvent.setup();
    renderForm();
    const checkbox = await screen.findByRole('checkbox', { name: 'fw-a' });

    expect(lastDispatchPayload('FormButtons.saveable')).toBe(false);

    await user.click(checkbox);
    await waitFor(() => expect(lastDispatchPayload('FormButtons.saveable')).toBe(true));
    expect(lastDispatchPayload('FormButtons.pristine')).toBe(false);

    await user.click(checkbox);
    await waitFor(() => expect(lastDispatchPayload('FormButtons.saveable')).toBe(false));
  });

  it('applies the firmware update to the selected servers', async() => {
    fetchMock.postOnce(postUrl, {});
    const user = userEvent.setup();
    renderForm();

    await user.click(await screen.findByRole('checkbox', { name: 'fw-a' }));
    await user.click(screen.getByRole('checkbox', { name: 'fw-b' }));
    await submitForm();

    await waitFor(() => expect(fetchMock.callHistory.called(postUrl, { method: 'POST' })).toBe(true));
    expect(JSON.parse(fetchMock.callHistory.lastCall(postUrl, { method: 'POST' }).options.body)).toEqual({
      action: 'apply_firmware_update_ansible',
      resources: [
        { href: `${window.location.origin}/api/physical_servers/1`, firmware_names: ['fw-a', 'fw-b'] },
      ],
    });
  });
});
