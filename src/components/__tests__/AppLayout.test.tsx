import React from 'react';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { FluentProvider, webLightTheme } from '@fluentui/react-components';
import { ValidationMessages } from '../AppLayout';
import type { ValidationError } from '../../types';

describe('validation feedback', () => {
  it('renders every validation error and warning message', () => {
    const issues: ValidationError[] = [
      { level: 'warning', code: 'migrated', message: 'Removed unsupported credential value.' },
      { level: 'warning', code: 'hive', message: 'HKCU targets the SYSTEM profile.' },
      { level: 'error', code: 'one', message: 'Error one.' },
      { level: 'error', code: 'two', message: 'Error two.' },
      { level: 'error', code: 'three', message: 'Error three.' },
      { level: 'error', code: 'four', message: 'Error four.' },
    ];

    const html = renderToStaticMarkup(
      <FluentProvider theme={webLightTheme}>
        <ValidationMessages issues={issues} />
      </FluentProvider>,
    );
    for (const issue of issues) expect(html).toContain(issue.message);
    expect(html.match(/data-validation-level="warning"/g)).toHaveLength(2);
    expect(html.match(/data-validation-level="error"/g)).toHaveLength(4);
  });
});
