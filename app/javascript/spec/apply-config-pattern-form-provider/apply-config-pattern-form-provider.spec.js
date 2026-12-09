import React from 'react';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import fetchMock from 'fetch-mock';
import { renderWithRedux } from '@@spec-helpers/mountForm';

import ApplyConfigPatternFormProvider from '../../components/apply-config-pattern-form-provider';

describe('ApplyConfigPatternFormProvider', () => {
  const recordId = '1';
  // The query strings contain quotes, brackets and "::", so the GET routes are matched on the decoded URL.
  const matchesUrl = (fragment) => ({ url }) => decodeURIComponent(url).includes(fragment);
  const patternsRoute = 'patterns';
  const serversRoute = 'servers';
  const postUrl = '/api/physical_servers/';

  let dispatchSpy;
  let originalRecord;

  const renderForm = () => renderWithRedux(<ApplyConfigPatternFormProvider />);

  const getPatternSelect = () => screen.findByRole('combobox', { name: 'Config Pattern' });
  const getServerSelect = () => screen.getByRole('combobox', { name: /Physical Server/ });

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

    // The component re-fetches the patterns whenever the form values change, so the routes must be reusable.
    fetchMock.get(matchesUrl(`/api/customization_scripts?attributes=manager_ref,name&expand=resources&filter[]=type='ManageIQ::Providers::Lenovo::PhysicalInfraManager::ConfigPattern'&filter[]=manager_id=${recordId}`), {
      resources: [
        { manager_ref: 'p1', name: 'pattern-1' },
        { manager_ref: 'p2', name: 'pattern-2' },
      ],
    }, { name: patternsRoute });
    fetchMock.get(matchesUrl(`/api/physical_servers?attributes=name,href&expand=resources&filter[]=ems_id=${recordId}`), {
      resources: [
        { href: '/api/physical_servers/1', name: 'server-1' },
        { href: '/api/physical_servers/2', name: 'server-2' },
      ],
    }, { name: serversRoute });
  });

  afterEach(() => {
    ManageIQ.record = originalRecord;
    dispatchSpy.mockRestore();
    fetchMock.removeRoutes();
    fetchMock.callHistory.clear();
  });

  it('initializes the form buttons', async() => {
    renderForm();
    await getPatternSelect();

    expect(dispatchSpy).toHaveBeenCalledWith({
      type: 'FormButtons.init',
      payload: expect.objectContaining({ newRecord: true, pristine: true, addClicked: expect.any(Function) }),
    });
    expect(dispatchSpy).toHaveBeenCalledWith({ type: 'FormButtons.customLabel', payload: 'Apply' });
    expect(fetchMock.callHistory.called(patternsRoute)).toBe(true);
  });

  it('renders the config patterns with the placeholder first', async() => {
    renderForm();
    const select = await getPatternSelect();

    const options = Array.from(select.querySelectorAll('option')).map((option) => option.textContent);
    expect(options).toEqual(['Choose a pattern', 'pattern-1', 'pattern-2']);
  });

  it('keeps the physical server field disabled until a pattern is chosen', async() => {
    renderForm();
    await getPatternSelect();

    expect(getServerSelect()).toBeDisabled();
    expect(fetchMock.callHistory.called(serversRoute)).toBe(false);
  });

  it('loads the physical servers and enables the field when a pattern is chosen', async() => {
    const user = userEvent.setup();
    renderForm();

    await user.selectOptions(await getPatternSelect(), 'pattern-1');

    await waitFor(() => expect(fetchMock.callHistory.called(serversRoute)).toBe(true));
    await waitFor(() => expect(getServerSelect()).toBeEnabled());
  });

  it('disables the physical server field again when the placeholder is chosen', async() => {
    const user = userEvent.setup();
    renderForm();
    const select = await getPatternSelect();

    await user.selectOptions(select, 'pattern-1');
    await waitFor(() => expect(getServerSelect()).toBeEnabled());

    await user.selectOptions(select, 'Choose a pattern');
    await waitFor(() => expect(getServerSelect()).toBeDisabled());
  });

  it('is not saveable until a pattern and a server are selected', async() => {
    const user = userEvent.setup();
    renderForm();

    await user.selectOptions(await getPatternSelect(), 'pattern-1');
    await waitFor(() => expect(getServerSelect()).toBeEnabled());
    expect(lastDispatchPayload('FormButtons.saveable')).toBe(false);
    expect(lastDispatchPayload('FormButtons.pristine')).toBe(false);

    await user.click(getServerSelect());
    await user.click(await screen.findByRole('option', { name: 'server-1' }));

    await waitFor(() => expect(lastDispatchPayload('FormButtons.saveable')).toBe(true));
  });

  it('applies the config pattern to the selected servers', async() => {
    fetchMock.postOnce(postUrl, {});
    const user = userEvent.setup();
    renderForm();

    await user.selectOptions(await getPatternSelect(), 'pattern-1');
    await waitFor(() => expect(getServerSelect()).toBeEnabled());
    await user.click(getServerSelect());
    await user.click(await screen.findByRole('option', { name: 'server-1' }));
    await submitForm();

    await waitFor(() => expect(fetchMock.callHistory.called(postUrl, { method: 'POST' })).toBe(true));
    expect(JSON.parse(fetchMock.callHistory.lastCall(postUrl, { method: 'POST' }).options.body)).toEqual({
      action: 'apply_config_pattern_ansible',
      resources: [{ href: '/api/physical_servers/1', pattern_id: 'p1' }],
    });
  });
});
