targetScope = 'subscription'

@minLength(1)
@maxLength(64)
param environmentName string

@minLength(1)
param location string

@minLength(1)
param resourceGroupName string = 'dossier_rg'

@minLength(1)
param sessionId string

@minLength(1)
param deployedBy string

param createdAt string

@minLength(36)
param entraAdminObjectId string
@minLength(1)
param entraAdminName string
@allowed([
  'User'
  'Group'
  'ServicePrincipal'
])
param entraAdminType string = 'User'

param appDbName string = 'dossier'
param containerImage string = 'mcr.microsoft.com/azuredocs/containerapps-helloworld:latest'
param publishIngress bool = false

@secure()
param dossierPasswordHash string = ''

@secure()
param dossierSecret string = ''

var containerAppName = 'ca-dossier-prod-2d84'
var environmentResourceName = 'cae-dossier-prod-2d84'
var postgresName = 'psql-dossier-prod-2d84'
var storageAccountName = 'stdossierprod2d84'
var fileShareName = 'dossierdata'
var registryName = 'crdossierprod2d84'
var logAnalyticsName = 'law-dossier-prod-2d84'
var appIdentityName = 'id-app-dossier-prod-2d84'
var githubIdentityName = 'id-gh-dossier-prod-2d84'
var storageMountName = 'dossier-data'

var tags = {
  'app-onboard-skill': 'true'
  'app-onboard-session-id': sessionId
  'created-at': createdAt
  environment: environmentName
  'deployed-by': deployedBy
}

// This group already exists. Referencing it avoids an update to its location or tags.
resource existingResourceGroup 'Microsoft.Resources/resourceGroups@2024-03-01' existing = {
  name: resourceGroupName
}

module logAnalytics './modules/log-analytics.bicep' = {
  name: 'dossierLogAnalytics'
  scope: existingResourceGroup
  params: {
    location: location
    workspaceName: logAnalyticsName
    tags: tags
  }
}

module identities './modules/identities.bicep' = {
  name: 'dossierIdentities'
  scope: existingResourceGroup
  params: {
    location: location
    appIdentityName: appIdentityName
    githubIdentityName: githubIdentityName
    tags: tags
  }
}

module registry './modules/container-registry.bicep' = {
  name: 'dossierContainerRegistry'
  scope: existingResourceGroup
  params: {
    location: location
    registryName: registryName
    tags: tags
  }
}

module postgres './modules/postgresql.bicep' = {
  name: 'dossierPostgreSQL'
  scope: existingResourceGroup
  params: {
    serverName: postgresName
    databaseName: appDbName
    firewallRuleName: 'AllowAll_2026-12-22_16-9-20'
    entraAdminObjectId: entraAdminObjectId
    entraAdminName: entraAdminName
    entraAdminType: entraAdminType
  }
}

module files './modules/azure-files.bicep' = {
  name: 'dossierAzureFiles'
  scope: existingResourceGroup
  params: {
    location: location
    storageAccountName: storageAccountName
    fileShareName: fileShareName
    tags: tags
  }
}

module environment './modules/container-app-environment.bicep' = {
  name: 'dossierContainerAppsEnvironment'
  scope: existingResourceGroup
  params: {
    location: location
    environmentName: environmentResourceName
    logAnalyticsWorkspaceId: logAnalytics.outputs.workspaceId
    tags: tags
  }
}

// Create the environment/storage and registry role assignments before linking
// the SMB share and before a real ACR image is activated.
module resourceRoleAssignments './modules/role-assignments.bicep' = {
  name: 'dossierResourceRoleAssignments'
  scope: existingResourceGroup
  params: {
    registryName: registryName
    storageAccountName: storageAccountName
    environmentPrincipalId: environment.outputs.principalId
    appPrincipalId: identities.outputs.appIdentityPrincipalId
    githubPrincipalId: identities.outputs.githubIdentityPrincipalId
  }
  dependsOn: [
    registry
    files
  ]
}

module environmentStorage './modules/container-app-environment-storage.bicep' = {
  name: 'dossierEnvironmentStorage'
  scope: existingResourceGroup
  params: {
    environmentName: environmentResourceName
    storageAccountName: storageAccountName
    fileShareName: fileShareName
    storageMountName: storageMountName
  }
  dependsOn: [
    resourceRoleAssignments
  ]
}

module containerApp './modules/container-app.bicep' = {
  name: 'dossierContainerApp'
  scope: existingResourceGroup
  params: {
    location: location
    appName: containerAppName
    environmentName: environmentResourceName
    environmentDefaultDomain: environment.outputs.defaultDomain
    appIdentityName: appIdentityName
    appIdentityResourceId: identities.outputs.appIdentityResourceId
    appIdentityClientId: identities.outputs.appIdentityClientId
    registryLoginServer: registry.outputs.loginServer
    postgresServerName: postgresName
    databaseName: appDbName
    storageMountName: storageMountName
    appPort: 3000
    containerImage: containerImage
    publishIngress: publishIngress
    dossierPasswordHash: dossierPasswordHash
    dossierSecret: dossierSecret
    tags: tags
  }
  dependsOn: [
    environmentStorage
    postgres
  ]
}

module githubAppRoleAssignment './modules/app-role-assignment.bicep' = {
  name: 'dossierGitHubAppRoleAssignment'
  scope: existingResourceGroup
  params: {
    appName: containerAppName
    githubPrincipalId: identities.outputs.githubIdentityPrincipalId
  }
  dependsOn: [
    containerApp
  ]
}

output containerAppFqdn string = containerApp.outputs.fqdn
output containerAppUrl string = 'https://${containerApp.outputs.fqdn}'
output containerAppResourceId string = containerApp.outputs.resourceId
output postgresqlHost string = postgres.outputs.fullyQualifiedDomainName
output registryLoginServer string = registry.outputs.loginServer
output appManagedIdentityClientId string = identities.outputs.appIdentityClientId
output appManagedIdentityPrincipalId string = identities.outputs.appIdentityPrincipalId
output githubManagedIdentityClientId string = identities.outputs.githubIdentityClientId
