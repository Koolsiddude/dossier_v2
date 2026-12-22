param appName string
param githubPrincipalId string

var containerAppsContributorRoleId = '358470bc-b998-42bd-ab17-a7e34c199c0f'

resource app 'Microsoft.App/containerApps@2026-07-01' existing = {
  name: appName
}

resource githubContainerAppsContributor 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(app.id, githubPrincipalId, containerAppsContributorRoleId)
  scope: app
  properties: {
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', containerAppsContributorRoleId)
    principalId: githubPrincipalId
    principalType: 'ServicePrincipal'
  }
}
