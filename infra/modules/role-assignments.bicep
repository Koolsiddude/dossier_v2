param registryName string
param storageAccountName string
param environmentPrincipalId string
param appPrincipalId string
param githubPrincipalId string

var acrPushRoleId = '8311e382-0749-4cb8-b61a-304f252e45ec'
var acrPullRoleId = '7f951dda-4ed3-4680-a7ca-43fe172d538d'
var smbManagedIdentityAdminRoleId = 'a235d3ee-5935-4cfb-8cc5-a3303ad5995e'

resource registry 'Microsoft.ContainerRegistry/registries@2026-11-01' existing = {
  name: registryName
}

resource storageAccount 'Microsoft.Storage/storageAccounts@2025-06-01' existing = {
  name: storageAccountName
}

resource githubAcrPush 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(registry.id, githubPrincipalId, acrPushRoleId)
  scope: registry
  properties: {
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', acrPushRoleId)
    principalId: githubPrincipalId
    principalType: 'ServicePrincipal'
  }
}

resource appAcrPull 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(registry.id, appPrincipalId, acrPullRoleId)
  scope: registry
  properties: {
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', acrPullRoleId)
    principalId: appPrincipalId
    principalType: 'ServicePrincipal'
  }
}

resource environmentFilesAccess 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(storageAccount.id, environmentPrincipalId, smbManagedIdentityAdminRoleId)
  scope: storageAccount
  properties: {
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', smbManagedIdentityAdminRoleId)
    principalId: environmentPrincipalId
    principalType: 'ServicePrincipal'
  }
}
