param environmentName string
param storageAccountName string
param fileShareName string
param storageMountName string

resource environment 'Microsoft.App/managedEnvironments@2026-07-01' existing = {
  name: environmentName
}

resource environmentStorage 'Microsoft.App/managedEnvironments/storages@2026-03-02-preview' = {
  parent: environment
  name: storageMountName
  properties: {
    azureFile: {
      accessMode: 'ReadWrite'
      accountName: storageAccountName
      identity: 'System'
      shareName: fileShareName
    }
  }
}

output storageMountName string = environmentStorage.name
