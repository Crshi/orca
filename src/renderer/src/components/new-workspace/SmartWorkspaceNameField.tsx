import React from 'react'
import { HostedSmartWorkspaceNameField } from './name-field/HostedSmartWorkspaceNameField'
import { renderSmartWorkspaceNameField } from './name-field/smart-workspace-name-field-surface'
import type { SmartWorkspaceNameFieldProps } from './name-field/smart-workspace-name-field-model'
import { useSmartWorkspaceNameFieldController } from './name-field/use-smart-workspace-name-field-controller'
import { useTranslate } from '../../i18n/use-translate'

export default function SmartWorkspaceNameField(
  props: SmartWorkspaceNameFieldProps
): React.JSX.Element {
  const t = useTranslate()
  const controller = useSmartWorkspaceNameFieldController(props)
  if (props.hostedDialog) {
    return (
      <HostedSmartWorkspaceNameField
        controller={controller}
        hostedDialog={props.hostedDialog}
        beforeNameExtra={props.hostedBeforeNameExtra}
        afterNameExtra={props.hostedAfterNameExtra}
        t={t}
      />
    )
  }
  return renderSmartWorkspaceNameField(controller, t)
}
