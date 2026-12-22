param location string
param appName string
param environmentName string
param environmentDefaultDomain string
param appIdentityName string
param appIdentityResourceId string
param appIdentityClientId string
param registryLoginServer string
param postgresServerName string
param databaseName string
param storageMountName string
param appPort int = 3000
param containerImage string
param publishIngress bool = false
@secure()
param dossierPasswordHash string = ''
@secure()
param dossierSecret string = ''
param tags object

var placeholderImage = 'mcr.microsoft.com/azuredocs/containerapps-helloworld:latest'
var isPlaceholder = containerImage == placeholderImage
var revisionSuffix = isPlaceholder ? 'bootstrap' : 'first-${take(last(split(containerImage, ':')), 12)}'
var postgresHost = '${postgresServerName}.postgres.database.azure.com'
var publicUrl = 'https://${appName}.${environmentDefaultDomain}'

resource environment 'Microsoft.App/managedEnvironments@2026-07-01' existing = {
  name: environmentName
}

resource app 'Microsoft.App/containerApps@2026-07-01' = {
  name: appName
  location: location
  tags: tags
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: {
      '${appIdentityResourceId}': {}
    }
  }
  properties: {
    managedEnvironmentId: environment.id
    workloadProfileName: 'Consumption'
    configuration: {
      activeRevisionsMode: 'Multiple'
      ingress: {
        external: publishIngress && !isPlaceholder
        targetPort: isPlaceholder ? 80 : appPort
        allowInsecure: false
        traffic: [
          {
            revisionName: '${appName}--${revisionSuffix}'
            weight: 100
          }
        ]
      }
      registries: isPlaceholder ? [] : [
        {
          server: registryLoginServer
          identity: appIdentityResourceId
        }
      ]
      secrets: isPlaceholder ? [] : [
        {
          name: 'dossier-password'
          value: dossierPasswordHash
        }
        {
          name: 'dossier-secret'
          value: dossierSecret
        }
      ]
    }
    template: {
      revisionSuffix: revisionSuffix
      containers: [
        {
          name: 'dossier'
          image: containerImage
          resources: {
            // The Bicep schema models CPU as an integer, but Consumption supports fractional cores.
            cpu: any('0.5')
            memory: '1Gi'
          }
          env: concat(
            [
              {
                name: 'NODE_ENV'
                value: 'production'
              }
              {
                name: 'PORT'
                value: string(isPlaceholder ? 80 : appPort)
              }
              {
                name: 'HOSTNAME'
                value: '0.0.0.0'
              }
              {
                name: 'PGHOST'
                value: postgresHost
              }
              {
                name: 'PGSSLMODE'
                value: 'require'
              }
              {
                name: 'PGDATABASE'
                value: databaseName
              }
              {
                name: 'PGUSER'
                value: appIdentityName
              }
              {
                name: 'AZURE_CLIENT_ID'
                value: appIdentityClientId
              }
              {
                name: 'DOSSIER_AZURE_POSTGRES'
                value: 'true'
              }
              {
                name: 'DOSSIER_DATA_DIR'
                value: '/data'
              }
              {
                name: 'DOSSIER_BACKUP_RETENTION_DAYS'
                value: '14'
              }
              {
                name: 'DOSSIER_TELEMETRY'
                value: 'off'
              }
              {
                name: 'DOSSIER_PROJECT_CHECKS'
                value: 'off'
              }
              {
                name: 'DOSSIER_PUBLIC_URL'
                value: publicUrl
              }
            ],
            isPlaceholder ? [] : [
              {
                name: 'DOSSIER_BLUE_GREEN'
                value: 'true'
              }
              {
                name: 'DOSSIER_PASSWORD'
                secretRef: 'dossier-password'
              }
              {
                name: 'DOSSIER_SECRET'
                secretRef: 'dossier-secret'
              }
            ]
          )
          probes: isPlaceholder ? [] : [
            {
              type: 'Startup'
              httpGet: {
                path: '/api/health'
                port: appPort
                scheme: 'HTTP'
              }
              periodSeconds: 10
              timeoutSeconds: 5
              failureThreshold: 30
            }
            {
              type: 'Readiness'
              httpGet: {
                path: '/api/health'
                port: appPort
                scheme: 'HTTP'
              }
              periodSeconds: 10
              timeoutSeconds: 5
              failureThreshold: 3
            }
            {
              type: 'Liveness'
              tcpSocket: {
                port: appPort
              }
              periodSeconds: 30
              timeoutSeconds: 5
              failureThreshold: 3
            }
          ]
          volumeMounts: isPlaceholder ? [] : [
            {
              volumeName: 'dossier-data'
              mountPath: '/data'
            }
          ]
        }
      ]
      scale: {
        minReplicas: 1
        maxReplicas: 1
      }
      volumes: isPlaceholder ? [] : [
        {
          name: 'dossier-data'
          storageName: storageMountName
          storageType: 'AzureFile'
          mountOptions: 'uid=1000,gid=1000,forceuid,forcegid,file_mode=0770,dir_mode=0770'
        }
      ]
    }
  }
}

output resourceId string = app.id
output fqdn string = app.properties.configuration.ingress.fqdn
